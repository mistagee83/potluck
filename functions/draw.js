// Team draw callables (SPEC 9b): a stand-alone draw, independent of projects. The teacher makes a draw and
// shows its code and QR code; students join with a nickname (no account; the device id keeps a phone on its
// own entry); the teacher draws balanced random teams, corrects or draws again, saves; each phone then shows
// its team. A saved draw can be put into one of the teacher's projects. No AI, no credits.
// Nothing here is read from the browser directly: the teacher's screen and the phones poll these callables,
// so the Hub's Firestore rules need no new block (plDraws and plDrawCodes are function-only by default).
import { Timestamp } from 'firebase-admin/firestore';
import {
  callable, fail, fs, teacher, teacherProject, needStatus, secretRef, sha256, rand, now, codeGuessGate,
} from './common.js';
import { writeGroup } from './teacher.js';
import {
  STATUS, LIMITS, makeCode, normalizeCode, CODE_RE, cleanNickname, nicknameKey, nicknameError, cleanText,
} from './engines/project.js';
import {
  DRAW_STATUS, DRAW_LIMITS, settingsError, teamCount, drawTeams, teamNames, moveMember, projectPlan,
} from './engines/draw.js';

const DEVICE_RE = /^[A-Za-z0-9_-]{16,100}$/;
const HOUR = 3600 * 1000;
const drawRef = (id) => fs().doc(`plDraws/${id}`);
const codeRef = (code) => fs().doc(`plDrawCodes/${code}`);
const expired = (d) => (d.expiresAt?.toMillis?.() ?? 0) <= now();

function str(v, max) {
  const t = cleanText(v, max);
  if (t === null) fail('invalid-argument', 'too-long');
  return t;
}
function cleanNames(list) {
  if (list === undefined) return undefined;
  if (!Array.isArray(list) || list.length > DRAW_LIMITS.teams[1]) fail('invalid-argument', 'bad-groups');
  return list.map((n) => str(n ?? '', DRAW_LIMITS.teamName) ?? '');
}

/** The caller's own draw (owner only), not expired. */
async function myDraw(req) {
  const me = teacher(req);
  const id = String(req.data?.drawId ?? '');
  if (!id) fail('invalid-argument', 'bad-request');
  const snap = await drawRef(id).get();
  if (!snap.exists || expired(snap.data())) fail('not-found', 'draw-gone');
  if (snap.data().owner !== me.uid) fail('permission-denied', 'not-yours');
  return { me, d: snap.data(), ref: snap.ref, id };
}

async function entrantsOf(ref) {
  const snap = await ref.collection('entrants').get();
  return snap.docs.map((x) => ({ id: x.id, nickname: x.data().nickname, key: x.data().key, joinedAt: x.data().joinedAt }))
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

/** What the teacher's screen shows: settings, status, the entrants and the teams (by entrant id). */
function teacherView(id, d, entrants) {
  return {
    drawId: id, code: d.code, title: d.title, mode: d.mode, value: d.value, teamNames: d.teamNames ?? [],
    status: d.status, teams: d.teams ?? null, round: d.round ?? 0, project: d.project ?? null,
    entrants: entrants.map(({ id: eid, nickname }) => ({ id: eid, nickname })),
    expiresAt: d.expiresAt.toMillis(),
  };
}

async function uniqueDrawCode(drawId, expiresAt) {
  for (let i = 0; i < 20; i += 1) {
    const code = makeCode(rand);
    const ref = codeRef(code);
    // project codes and draw codes never clash: a student typing a code reaches one thing
    const ok = await fs().runTransaction(async (tx) => {
      const [a, b] = await Promise.all([tx.get(ref), tx.get(fs().doc(`plCodes/${code}`))]);
      if (b.exists) return false;
      if (a.exists && (a.data().expiresAt?.toMillis?.() ?? 0) > now()) return false;
      tx.set(ref, { drawId, expiresAt });
      return true;
    });
    if (ok) return code;
  }
  fail('internal', 'no-code');
}

// ---- teacher ------------------------------------------------------------------------------------------------

/** A new draw: { title?, mode, value, teamNames? } → { drawId, code }. */
export const plDrawCreate = callable(async (req) => {
  const me = teacher(req);
  const { mode, value } = req.data ?? {};
  const err = settingsError({ mode, value: Number(value) });
  if (err) fail('invalid-argument', err);
  const mine = await fs().collection('plDraws').where('owner', '==', me.uid).select('expiresAt').get();
  if (mine.docs.filter((x) => !expired(x.data())).length >= DRAW_LIMITS.perTeacher) fail('resource-exhausted', 'too-many-draws');
  const ref = fs().collection('plDraws').doc();
  const expiresAt = Timestamp.fromMillis(now() + DRAW_LIMITS.hours * HOUR);
  const code = await uniqueDrawCode(ref.id, expiresAt);
  await ref.set({
    owner: me.uid, code, title: str(req.data?.title ?? '', DRAW_LIMITS.title) || 'Team draw',
    mode, value: Number(value), teamNames: cleanNames(req.data?.teamNames) ?? [],
    status: DRAW_STATUS.open, teams: null, round: 0, project: null, createdAt: now(), updatedAt: now(), expiresAt,
  });
  return { drawId: ref.id, code };
});

/** The teacher's draws of the last 24 hours, newest first. */
export const plDrawList = callable(async (req) => {
  const me = teacher(req);
  const snap = await fs().collection('plDraws').where('owner', '==', me.uid).get();
  const draws = snap.docs.filter((x) => !expired(x.data())).map((x) => {
    const d = x.data();
    return { drawId: x.id, title: d.title, code: d.code, status: d.status, teams: d.teams?.length ?? 0, createdAt: d.createdAt, project: d.project ?? null };
  }).sort((a, b) => b.createdAt - a.createdAt);
  return { draws };
});

/** One draw with its entrants (the teacher's screen polls this). */
export const plDrawGet = callable(async (req) => {
  const { d, ref, id } = await myDraw(req);
  return teacherView(id, d, await entrantsOf(ref));
});

/**
 * Changes to a draw: settings (open or drawn), kick (remove an entrant), run (draw the teams), move (one
 * entrant to another team), reopen (back to joining), save (the phones show the teams), delete.
 */
export const plDrawAction = callable(async (req) => {
  const { d, ref, id } = await myDraw(req);
  const action = String(req.data?.action ?? '');
  const patch = { updatedAt: now() };
  const editable = [DRAW_STATUS.open, DRAW_STATUS.drawn].includes(d.status);
  const needEditable = () => { if (!editable) fail('failed-precondition', 'draw-saved'); };

  if (action === 'delete') {
    await fs().recursiveDelete(ref);
    await codeRef(d.code).delete().catch(() => {});
    return { ok: true };
  }
  if (action === 'settings') {
    needEditable();
    const mode = req.data?.mode ?? d.mode;
    const value = Number(req.data?.value ?? d.value);
    const err = settingsError({ mode, value });
    if (err) fail('invalid-argument', err);
    Object.assign(patch, { mode, value });
    if (req.data?.title !== undefined) patch.title = str(req.data.title, DRAW_LIMITS.title) || 'Team draw';
    const names = cleanNames(req.data?.teamNames);
    if (names) {
      patch.teamNames = names;
      // renaming keeps a drawn result; the names show at once
      if (d.teams) patch.teams = d.teams.map((t, i) => ({ ...t, name: teamNames(names, d.teams.length)[i] }));
    }
    if (d.status === DRAW_STATUS.drawn && (mode !== d.mode || value !== d.value)) Object.assign(patch, { status: DRAW_STATUS.open, teams: null });
  } else if (action === 'kick') {
    needEditable();
    const eid = String(req.data?.entrantId ?? '');
    await ref.collection('entrants').doc(eid).delete();
    if (d.teams) patch.teams = d.teams.map((t) => ({ ...t, members: t.members.filter((x) => x !== eid) }));
  } else if (action === 'run') {
    needEditable();
    const entrants = await entrantsOf(ref);
    if (entrants.length < 2) fail('failed-precondition', 'too-few');
    const count = teamCount(entrants.length, d.mode, d.value);
    const names = teamNames(d.teamNames, count);
    patch.teams = drawTeams(entrants.map((e) => e.id), count, rand).map((members, i) => ({ name: names[i], members }));
    patch.status = DRAW_STATUS.drawn;
    patch.round = (d.round ?? 0) + 1;
  } else if (action === 'move') {
    if (d.status !== DRAW_STATUS.drawn) fail('failed-precondition', 'not-drawn');
    const eid = String(req.data?.entrantId ?? '');
    const to = Number(req.data?.team);
    if (!d.teams.some((t) => t.members.includes(eid))) fail('not-found', 'no-student');
    const moved = moveMember(d.teams.map((t) => t.members), eid, to);
    patch.teams = d.teams.map((t, i) => ({ ...t, members: moved[i] }));
  } else if (action === 'reopen') {
    if (d.status !== DRAW_STATUS.drawn) fail('failed-precondition', 'not-drawn');
    Object.assign(patch, { status: DRAW_STATUS.open, teams: null });
  } else if (action === 'save') {
    if (d.status !== DRAW_STATUS.drawn) fail('failed-precondition', 'not-drawn');
    if (d.teams.some((t) => !t.members.length)) fail('failed-precondition', 'empty-team');
    Object.assign(patch, { status: DRAW_STATUS.saved, savedAt: now() });
  } else {
    fail('invalid-argument', 'bad-request');
  }
  await ref.update(patch);
  return teacherView(id, { ...d, ...patch }, await entrantsOf(ref));
});

/**
 * Puts a saved draw into one of the teacher's projects (lead teacher; Setting up or Running).
 * Setting up: the teams become the project's groups (names and number). Running: team i goes into the
 * project's i-th group, extra teams become new groups. Students already in the project with a nickname from
 * the draw move to their group (their claimed tasks are released, as when the teacher moves them); the others
 * land in their group when they join the project with the same nickname (plJoin reads plSecrets.preassign).
 */
export const plDrawAttach = callable(async (req) => {
  const { d, ref: dref, id: drawId } = await myDraw(req);
  if (d.status !== DRAW_STATUS.saved) fail('failed-precondition', 'not-saved');
  const { p, ref: pref, id: pid } = await teacherProject(req, req.data?.projectId, 'lead');
  needStatus(p, STATUS.setup, STATUS.running);
  const entrants = await entrantsOf(dref);
  const keyOf = Object.fromEntries(entrants.map((e) => [e.id, e.key]));
  const teams = d.teams.map((t) => ({ name: t.name, keys: t.members.map((m) => keyOf[m]).filter(Boolean) }));
  if (teams.length > LIMITS.groups[1]) fail('failed-precondition', 'too-many-groups');

  const groups = p.status === STATUS.running
    ? (await pref.collection('groups').get()).docs.map((g) => ({ id: g.id, order: g.data().order }))
    : [];
  const plan = projectPlan({ status: p.status, teams, groups, nextGroup: p.nextGroup ?? null });
  if (p.status === STATUS.running && groups.length + plan.newGroups.length > LIMITS.groups[1]) fail('failed-precondition', 'too-many-groups');
  const preassign = {};
  teams.forEach((t, i) => t.keys.forEach((k) => { preassign[k] = plan.targets[i]; }));

  const batch = fs().batch();
  let moved = 0;
  if (p.status === STATUS.setup) {
    batch.update(pref, { groupNames: plan.groupNames, updatedAt: now() });
  } else {
    plan.newGroups.forEach((g) => writeGroup(batch, pref, g.id, g.name, g.order, p.skeleton));
    batch.update(pref, { nextGroup: plan.nextGroup, updatedAt: now() });
    const [students, tasks] = await Promise.all([pref.collection('students').get(), pref.collection('tasks').where('ownerSid', '!=', null).get()]);
    students.forEach((s) => {
      const target = preassign[s.data().key];
      if (!target || s.data().groupId === target) return;
      moved += 1;
      batch.update(s.ref, { groupId: target });
      tasks.forEach((t) => { if (t.data().ownerSid === s.id) batch.update(t.ref, { ownerSid: null, updatedAt: now() }); });
    });
  }
  batch.set(secretRef(pid), { preassign, preassignFrom: drawId, preassignAt: now() }, { mergeFields: ['preassign', 'preassignFrom', 'preassignAt'] });
  batch.update(dref, { project: { id: pid, title: p.title, at: now() }, updatedAt: now() });
  await batch.commit();
  return { projectId: pid, status: p.status, groups: plan.targets.length, newGroups: plan.newGroups.length, moved };
});

// ---- students (no account) ------------------------------------------------------------------------------------

/**
 * Join a draw with its code and a nickname: { code, nickname, deviceId } → { drawId, entrantId }.
 * One entry per device: joining again from the same phone with another nickname renames the entry.
 */
export const plDrawJoin = callable(async (req) => {
  const code = normalizeCode(req.data?.code);
  if (!CODE_RE.test(code)) fail('invalid-argument', 'bad-draw-code');
  const nickError = nicknameError(req.data?.nickname);
  if (nickError) fail('invalid-argument', nickError);
  const deviceId = String(req.data?.deviceId ?? '');
  if (!DEVICE_RE.test(deviceId)) fail('invalid-argument', 'bad-device');
  const tries = await codeGuessGate(req);
  const cs = await codeRef(code).get();
  if (!cs.exists || (cs.data().expiresAt?.toMillis?.() ?? 0) <= now()) {
    await tries.miss();
    fail('not-found', 'bad-draw-code');
  }
  const dref = drawRef(cs.data().drawId);
  const nickname = cleanNickname(req.data.nickname);
  const key = nicknameKey(nickname);
  const deviceHash = sha256(deviceId);
  const entrants = dref.collection('entrants');
  const count = (await entrants.count().get()).data().count;
  const entrantId = await fs().runTransaction(async (tx) => {
    const ds = await tx.get(dref);
    if (!ds.exists || expired(ds.data())) fail('not-found', 'bad-draw-code');
    const [sameName, sameDevice] = await Promise.all([
      tx.get(entrants.where('key', '==', key).limit(1)),
      tx.get(entrants.where('deviceHash', '==', deviceHash).limit(1)),
    ]);
    const mineByName = !sameName.empty && sameName.docs[0].data().deviceHash === deviceHash;
    if (mineByName) return sameName.docs[0].id;
    if (!sameName.empty) fail('already-exists', 'nickname-taken');
    if (ds.data().status !== DRAW_STATUS.open) fail('failed-precondition', 'draw-closed');
    if (!sameDevice.empty) {
      tx.update(sameDevice.docs[0].ref, { nickname, key });
      return sameDevice.docs[0].id;
    }
    if (count >= DRAW_LIMITS.entrants) fail('resource-exhausted', 'draw-full');
    const eref = entrants.doc();
    tx.set(eref, { nickname, key, deviceHash, joinedAt: now() });
    return eref.id;
  });
  return { drawId: dref.id, entrantId, nickname };
});

/**
 * Polled by a phone: { drawId, entrantId, deviceId } → { status, title, nickname, teams, team? }.
 * The team (its name and members' nicknames) is there only once the teacher has saved.
 */
export const plDrawStatus = callable(async (req) => {
  const deviceId = String(req.data?.deviceId ?? '');
  if (!DEVICE_RE.test(deviceId)) fail('invalid-argument', 'bad-device');
  const dref = drawRef(String(req.data?.drawId ?? '') || '-');
  const [ds, es] = await Promise.all([dref.get(), dref.collection('entrants').doc(String(req.data?.entrantId ?? '') || '-').get()]);
  if (!ds.exists || expired(ds.data())) fail('not-found', 'draw-gone');
  if (!es.exists || es.data().deviceHash !== sha256(deviceId)) fail('not-found', 'not-in-draw');
  const d = ds.data();
  const out = { status: d.status, title: d.title, nickname: es.data().nickname, teams: d.teams?.length ?? 0 };
  if (d.status !== DRAW_STATUS.saved) return out;
  const index = d.teams.findIndex((t) => t.members.includes(es.id));
  if (index < 0) return out;
  const names = Object.fromEntries((await dref.collection('entrants').get()).docs.map((x) => [x.id, x.data().nickname]));
  return { ...out, team: { index, name: d.teams[index].name, members: d.teams[index].members.map((m) => names[m]).filter(Boolean) } };
});

// ---- clean-up (plCleanup, daily) ----------------------------------------------------------------------------

/** Deletes draws (with their entrants) and draw codes past their 24 hours. Returns the count deleted. */
export async function deleteExpiredDraws(at = now()) {
  const cut = Timestamp.fromMillis(at);
  const [draws, codes] = await Promise.all([
    fs().collection('plDraws').where('expiresAt', '<=', cut).get(),
    fs().collection('plDrawCodes').where('expiresAt', '<=', cut).get(),
  ]);
  for (const d of draws.docs) await fs().recursiveDelete(d.ref);
  await Promise.all(codes.docs.map((c) => c.ref.delete()));
  return draws.size;
}

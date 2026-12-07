// Team draw, the teacher's side (SPEC 9b): #/draw lists today's draws and starts a new one; #/draw/<id> is the
// draw itself: the code and QR code to show, the names as they arrive, the draw (with the show from
// draw-show.js), corrections, saving, and putting the saved teams into a project. teacher.js owns the page;
// this module renders the two views and handles their buttons. The draw is polled (no Firestore reads).
import { esc, fmtDate } from './ui.js';
import { encodeQr, qrSvg } from '/engines/qr.js';
import { DRAW_LIMITS, teamCount, defaultTeamNames } from '/engines/draw.js';
import { playShow, teamColor } from './draw-show.js';

export function drawModule(ctx) {
  const { S, val, clear, act, call, render, go, publicBaseUrl } = ctx;
  const off = () => (S.busy ? 'disabled' : '');
  const R = { settingsOpen: false, list: null, cur: null, id: null, seen: new Set(), timer: null, attached: null, qr: { code: null, svg: '' } };
  S.drawState = R;

  const joinUrl = (code) => `${publicBaseUrl()}/draw.html?code=${code}`;
  const shortUrl = () => {
    const base = publicBaseUrl().replace(/^https?:\/\//, '');
    return /^(localhost|127\.)/.test(base) ? `${base}/draw.html` : `${base}/draw`;
  };
  const nameOf = (eid) => R.cur?.entrants.find((e) => e.id === eid)?.nickname ?? '';
  const STATUS = { open: ['Joining', 'warn'], drawn: ['Drawn, not saved', ''], saved: ['Saved', 'ok'] };
  const chip = (s) => `<span class="chip ${STATUS[s]?.[1] ?? ''}">${esc(STATUS[s]?.[0] ?? s)}</span>`;

  // ---- data ---------------------------------------------------------------------------------------------------
  async function loadList() {
    try { R.list = (await call('plDrawList', {})).draws; } catch { R.list = []; }
    render();
  }
  async function poll() {
    clearTimeout(R.timer);
    const id = R.id;
    if (!id) return;
    if (document.visibilityState === 'visible') {
      try {
        const v = await call('plDrawGet', { drawId: id });
        // only a change redraws the page (a redraw would close open panels and lists)
        if (R.id === id && JSON.stringify(v) !== JSON.stringify(R.cur)) { R.cur = v; render(); }
      } catch (e) {
        if (R.id === id && e.reason === 'draw-gone') { R.cur = { gone: true }; render(); return; }
      }
    }
    if (R.id === id) R.timer = setTimeout(poll, !R.cur || R.cur.status === 'open' ? 2500 : 8000);
  }
  /** Called by the router: opens a draw (#/draw/<id>) or the list (#/draw). */
  function open(id = null) {
    clearTimeout(R.timer);
    R.attached = null;
    if (id !== R.id) { R.cur = null; R.seen = new Set(); }
    R.id = id;
    if (id) poll(); else loadList();
  }
  function leave() { clearTimeout(R.timer); R.id = null; R.cur = null; }

  // ---- list and new draw ---------------------------------------------------------------------------------------
  function settingsFields(d = {}) {
    const mode = val('drawMode', d.mode ?? 'count');
    const [min, max] = mode === 'size' ? DRAW_LIMITS.size : DRAW_LIMITS.teams;
    const value = val('drawValue', d.value ?? (mode === 'size' ? 4 : 4));
    return `<fieldset class="field"><legend>Make teams by</legend>
        <div class="seg" role="radiogroup">
          <label class="check"><input type="radio" name="drawMode" value="count" data-k="drawMode" ${mode === 'count' ? 'checked' : ''}> Number of teams</label>
          <label class="check"><input type="radio" name="drawMode" value="size" data-k="drawMode" ${mode === 'size' ? 'checked' : ''}> Students per team</label>
        </div></fieldset>
      <div class="field"><label for="draw-value">${mode === 'size' ? `Students per team (${min}-${max})` : `Teams (${min}-${max})`}</label>
        <input id="draw-value" type="number" min="${min}" max="${max}" style="max-width:140px" data-k="drawValue" value="${esc(value)}"></div>
      <div class="field"><label for="draw-names">Team names <span class="muted small">(optional, one per line; the rest are Team 1, Team 2 …)</span></label>
        <textarea id="draw-names" rows="3" data-k="drawNames" placeholder="Team 1">${esc(val('drawNames', (d.teamNames ?? []).join('\n')))}</textarea></div>`;
  }
  const settingsPayload = (d = {}) => ({
    mode: val('drawMode', d.mode ?? 'count'),
    value: Number(val('drawValue', d.value ?? 4)),
    teamNames: val('drawNames', (d.teamNames ?? []).join('\n')).split('\n').map((x) => x.trim()).slice(0, DRAW_LIMITS.teams[1]),
  });

  function listView() {
    const list = R.list;
    return `<h1>Team draw</h1>
      <p class="muted">Draw random teams in class. Students scan the QR code with their phones and type a nickname. You see the teams first, then save them, and every phone shows its team. You can put the saved teams into a project.</p>
      <div class="box stack"><h2>New draw</h2>
        <div class="field"><label for="draw-title">Name <span class="muted small">(optional)</span></label>
          <input id="draw-title" type="text" maxlength="${DRAW_LIMITS.title}" placeholder="Team draw" data-k="drawTitle" value="${esc(val('drawTitle'))}"></div>
        ${settingsFields()}
        <p><button class="btn primary" type="button" data-drawcreate ${off()}>Start the draw</button></p></div>
      <h2>Today’s draws</h2>
      ${list === null ? '<p class="muted">Loading.</p>' : list.length ? `<div class="list">${list.map((d) => `<a class="box card choice draw-card" href="#/draw/${esc(d.drawId)}">
          <span class="row"><strong>${esc(d.title)}</strong>${chip(d.status)}</span>
          <span class="muted small">Code ${esc(d.code)} · ${d.teams ? `${d.teams} teams · ` : ''}${esc(fmtDate(d.createdAt))}${d.project ? ` · in ${esc(d.project.title)}` : ''}</span></a>`).join('')}</div>`
        : '<p class="muted">No draws today. A draw is deleted after 24 hours.</p>'}`;
  }

  // ---- one draw ------------------------------------------------------------------------------------------------
  function qrFor(code) {
    if (R.qr.code !== code) R.qr = { code, svg: qrSvg(encodeQr(joinUrl(code), { ecl: 'M' }), { label: `QR code: ${joinUrl(code)}` }) };
    return R.qr.svg;
  }

  function joinPanel(d) {
    const n = d.entrants.length;
    const teams = teamCount(n, d.mode, d.value);
    const fresh = d.entrants.filter((e) => !R.seen.has(e.id));
    fresh.forEach((e) => R.seen.add(e.id));
    const isNew = (e) => fresh.includes(e) && R.seen.size > fresh.length;
    return `<div class="draw-join">
        <div class="box draw-code stack">
          <div class="qr">${qrFor(d.code)}</div>
          <p class="draw-url">${esc(shortUrl())}</p>
          <p class="code">${esc(d.code)}</p>
        </div>
        <div class="box stack draw-names">
          <div class="row head"><h2><span class="draw-n">${n}</span> joined</h2>
            ${n >= 2 ? `<span class="muted small">${teams} team${teams === 1 ? '' : 's'} of ${Math.floor(n / teams)}${n % teams ? `-${Math.ceil(n / teams)}` : ''}</span>` : ''}</div>
          ${n ? `<ul class="name-cloud">${d.entrants.map((e) => `<li class="name-sticker${isNew(e) ? ' pop' : ''}">${esc(e.nickname)}
              <button type="button" class="kick" data-drawkick="${esc(e.id)}" aria-label="Remove ${esc(e.nickname)}" ${off()}>×</button></li>`).join('')}</ul>`
            : '<p class="muted draw-waiting">Waiting for the first student. The names appear here.</p>'}
          <p><button class="btn primary block" type="button" data-drawrun ${n < 2 ? 'disabled' : off()}>Draw the teams</button></p>
        </div>
      </div>`;
  }

  function teamCards(d, editable) {
    return `<div class="draw-teams">${d.teams.map((t, i) => `<section class="box team-card t-${teamColor(i)}">
        <h3>${esc(t.name)} <span class="muted small">${t.members.length}</span></h3>
        <ul class="plain">${t.members.map((m) => `<li class="row member"><span>${esc(nameOf(m))}</span>
          ${editable ? `<select data-drawmove="${esc(m)}" aria-label="Team of ${esc(nameOf(m))}" ${off()}>${d.teams.map((x, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}</li>`).join('') || '<li class="muted">Nobody yet.</li>'}</ul>
      </section>`).join('')}</div>`;
  }

  function attachBox(d) {
    const mine = (S.projects ?? []).filter((p) => p.owner === ctx.uid() && ['setup', 'running'].includes(p.status));
    const a = R.attached;
    const done = d.project ? `<p class="note">These teams are in <a href="#/p/${esc(d.project.id)}/${a?.status === 'setup' ? 'setup' : 'groups'}">${esc(d.project.title)}</a>.${a ? ` ${a.status === 'setup' ? `The project will have ${a.groups} groups with these names.` : `${a.newGroups ? `${a.newGroups} new group${a.newGroups === 1 ? '' : 's'}. ` : ''}${a.moved} student${a.moved === 1 ? '' : 's'} moved.`}` : ''} Students who join the project with the same nickname land in their team’s group.</p>` : '';
    return `<div class="box stack"><h2>Put the teams into a project</h2>
      <p class="muted">A project that is setting up gets these teams as its groups. In a running project team 1 goes into the first group, team 2 into the second, and so on; extra teams become new groups. Students already in the project move to their team’s group; their claimed tasks become unclaimed.</p>
      ${done}
      ${mine.length ? `<div class="row"><select data-k="drawProject" aria-label="Project">${mine.map((p) => `<option value="${esc(p.id)}" ${val('drawProject', mine[0].id) === p.id ? 'selected' : ''}>${esc(p.title)} (${p.status === 'setup' ? 'setting up' : 'running'})</option>`).join('')}</select>
        <button class="btn" type="button" data-drawattach ${off()}>Put the teams in</button></div>`
        : '<p class="muted">You have no project that is setting up or running.</p>'}
    </div>`;
  }

  function oneView() {
    const d = R.cur;
    if (!d) return '<p class="muted">Loading the draw.</p>';
    if (d.gone) return `<h1>Team draw</h1><p class="error">This draw is not available any more. Draws are deleted after 24 hours.</p><p><a class="btn" href="#/draw">Back to the draws</a></p>`;
    const head = `<div class="row head draw-head"><h1>${esc(d.title)}</h1><span class="row">${chip(d.status)}
        <button class="btn sm" type="button" data-drawfull>${document.fullscreenElement ? 'Exit full screen' : 'Full screen'}</button>
        <a class="btn sm" href="#/draw">All draws</a></span></div>`;
    // deleting works in every state: the code stops working, the phones stop showing the draw
    const foot = `<p class="muted small">This draw is deleted on ${esc(fmtDate(d.expiresAt))}. <button class="link-btn danger" type="button" data-drawdelete ${off()}>Delete it now</button></p>`;
    if (d.status === 'open') {
      return `${head}${joinPanel(d)}
        <details class="box no-print" data-drawsettingsbox ${R.settingsOpen ? 'open' : ''}><summary>Team settings</summary><div class="stack">${settingsFields(d)}
          <p><button class="btn sm" type="button" data-drawsettings ${off()}>Save the settings</button></p></div></details>${foot}`;
    }
    if (d.status === 'drawn') {
      return `${head}<p class="muted">Only you see these teams. Move a student with the list next to their name, draw again, or save to show the teams on the phones.</p>
        ${teamCards(d, true)}
        <div class="row draw-actions"><button class="btn primary" type="button" data-drawsave ${off()}>Save and show on the phones</button>
          <button class="btn" type="button" data-drawrun ${off()}>Draw again</button>
          <button class="btn" type="button" data-drawreplay ${off()}>Play the show again</button>
          <button class="link-btn" type="button" data-drawreopen ${off()}>Let more students join</button></div>${foot}`;
    }
    return `${head}<p class="note">Saved. Every phone shows its team.</p>
      ${teamCards(d, false)}
      <p class="row"><button class="btn" type="button" data-drawreplay ${off()}>Play the show again</button></p>
      ${attachBox(d)}${foot}`;
  }

  // ---- the show --------------------------------------------------------------------------------------------------
  const show = (d) => playShow({ title: d.title, teams: d.teams.map((t) => ({ name: t.name, members: t.members.map(nameOf) })) }).done;

  // ---- events ------------------------------------------------------------------------------------------------------
  const action = (key, data) => act(key, async () => { R.cur = await call('plDrawAction', { drawId: R.id, ...data }); });
  function onClick(d) {
    if ('drawcreate' in d) {
      act('drawcreate', async () => {
        const { drawId } = await call('plDrawCreate', { title: val('drawTitle'), ...settingsPayload() });
        clear('draw'); go(`#/draw/${drawId}`);
      });
      return true;
    }
    if ('drawsettings' in d) { action('drawsettings', { action: 'settings', ...settingsPayload(R.cur) }).then(() => clear('draw')); return true; }
    if (d.drawkick) { action('drawkick', { action: 'kick', entrantId: d.drawkick }); return true; }
    if ('drawrun' in d) {
      act('drawrun', async () => {
        R.cur = await call('plDrawAction', { drawId: R.id, action: 'run' });
        render();
        await show(R.cur);
      });
      return true;
    }
    if ('drawreplay' in d) { show(R.cur); return true; }
    if ('drawreopen' in d) { action('drawreopen', { action: 'reopen' }); return true; }
    if ('drawsave' in d) { action('drawsave', { action: 'save' }).then(() => { S.flash = ''; }); return true; }
    if ('drawdelete' in d) {
      if (!confirm('Delete this draw? The code stops working and the phones stop showing it. Projects keep the teams you put in them.')) return true;
      act('drawdelete', async () => { await call('plDrawAction', { drawId: R.id, action: 'delete' }); go('#/draw'); });
      return true;
    }
    if ('drawattach' in d) {
      const mine = (S.projects ?? []).filter((p) => p.owner === ctx.uid() && ['setup', 'running'].includes(p.status));
      const pid = val('drawProject', mine[0]?.id);
      const p = mine.find((x) => x.id === pid);
      if (!p) return true;
      const warn = p.status === 'running'
        ? `Put these teams into “${p.title}”? Students already in the project move to their team’s group, and their claimed tasks become unclaimed.`
        : `Put these teams into “${p.title}”? Its groups get these names (${R.cur.teams.length} groups).`;
      if (!confirm(warn)) return true;
      act('drawattach', async () => {
        R.attached = await call('plDrawAttach', { drawId: R.id, projectId: pid });
        R.cur = await call('plDrawGet', { drawId: R.id });
      });
      return true;
    }
    if ('drawfull' in d) {
      if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => {});
      return true;
    }
    return false;
  }
  function onChange(target) {
    if (target.dataset?.drawmove) {
      action('drawmove', { action: 'move', entrantId: target.dataset.drawmove, team: Number(target.value) });
      return true;
    }
    if (target.dataset?.k === 'drawMode') { delete ctx.D.drawValue; render(); return true; }
    return false;
  }
  document.addEventListener('toggle', (e) => { if (e.target.matches?.('[data-drawsettingsbox]')) R.settingsOpen = e.target.open; }, true);
  document.addEventListener('fullscreenchange', () => { document.body.classList.toggle('projector', !!document.fullscreenElement); render(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && R.id) poll(); });

  return { open, leave, listView, oneView, onClick, onChange, defaultTeamNames };
}

// The AI parts of the teacher page (SPEC 7-9): credits, the idea form, tailoring step by step with
// approve / new version / discard, and the final written feedback per group. teacher.js owns the state
// and the page; this module renders its parts and handles its buttons.
import { esc, markdown, errorText } from './ui.js';
import { balance } from '/engines/hub/credits.js';
import {
  STEPS, TAILOR_STEPS, LANGUAGES, actionFor, launchProblems, IDEA_FIELDS, SPARK_TOPIC_MAX, isRunning, checkInputs, checkIdea, checkSpark,
} from '/engines/ai.js';
import { PRODUCT_TYPES, CEFR } from '/engines/skeleton.js';

const STEP_HELP = {
  plan: 'Phases, lesson-by-lesson run and milestones for your time and class.',
  groups: 'The brief the groups get, different angles per group if it helps, and the roles.',
  tasks: 'The tasks on each group’s board, phase by phase.',
  assessment: 'Criteria with four levels, self-assessment and teammate questions.',
  handouts: 'Printable sheets for the students (optional).',
  idea: 'The basics, phases, milestones and roles from your idea.',
};

// How long the browser waits for an AI call (the function itself stops after 300 s). If it stops waiting
// earlier (a phone going to sleep, a weak network), the work still finishes and lands in the project.
const AI_WAIT_MS = 330_000;
const stoppedWaiting = (e) => e?.reason === 'timeout' || e?.reason === 'network';
/** A Firestore-style document id made in the browser, so the project can be opened before the draft is ready. */
function newProjectId() {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => abc[b % abc.length]).join('');
}

export function aiModule(ctx) {
  const { S, val, clear, act, call, render } = ctx;
  const off = () => (S.busy ? 'disabled' : '');

  // ---- credits ----------------------------------------------------------------------------------------
  const bal = () => balance(S.credits ?? {}, Date.now());
  const price = (action) => S.prices?.[`potluck/${action}`];
  const costLabel = (action) => {
    const n = price(action);
    if (n === undefined || n === null) return 'not available yet';
    return n === 0 ? 'free' : `${n} credit${n === 1 ? '' : 's'}`;
  };
  const canPay = (action) => {
    const n = price(action);
    return n !== undefined && n !== null && (bal().unlimited || bal().total >= n);
  };
  function creditsLine() {
    const b = bal();
    return `<p class="muted small">${b.unlimited ? 'Unlimited credits' : `You have ${b.total} credit${b.total === 1 ? '' : 's'}`} ·
      <a href="${esc(ctx.hubAccountUrl)}" target="_blank" rel="noopener">Get credits or a Hub pass</a></p>`;
  }

  // ---- field errors: marked on the field itself (red outline, the message under it) ---------------------------
  // An error names a field of the check (engines/ai.js); these are the inputs that show it, the first one
  // carries the message.
  const FIELD_INPUTS = { subjects: ['subject0'], groupSize: ['sizeMin', 'sizeMax'], ages: ['ageMin', 'ageMax'] };
  const inputsOf = (field) => FIELD_INPUTS[field] ?? [field];
  const MARKED_INPUTS = new Set([
    'subject0', 'groupCount', 'sizeMin', 'sizeMax', 'amount', 'unit', 'lessonMinutes', 'ageMin', 'ageMax', 'cefr', 'language', 'context',
    'topic', 'productType', ...Object.keys(IDEA_FIELDS),
  ]);
  const errorFor = (key) => (S.fieldErrors ?? []).find((e) => inputsOf(e.field).includes(key));
  /** { cls, attrs, msg } for the input `key` (without prefix) of the form with this prefix. */
  function mark(prefix, key) {
    const e = errorFor(key);
    if (!e) return { cls: '', attrs: '', msg: '' };
    const first = inputsOf(e.field)[0] === key;
    const id = `${prefix}${key}-err`;
    return {
      cls: ' invalid',
      attrs: ` aria-invalid="true"${first ? ` aria-describedby="${id}"` : ''}`,
      msg: first ? `<span class="field-error" id="${id}">${esc(e.message)}</span>` : '',
    };
  }
  /** After a refused check: bring the first marked field into view and put the cursor in it. */
  function focusFirstError() {
    setTimeout(() => {
      const el = document.querySelector('[aria-invalid="true"]');
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus({ preventScroll: true });
    }, 50);
  }
  /** A check in the browser before any call (the server checks the same again). */
  function refuse(errors, at) {
    S.fieldErrors = errors; S.fieldErrorsAt = at; S.error = ''; S.flash = '';
    render(); focusFirstError();
  }

  // ---- class inputs (shared by the idea form and tailoring) -------------------------------------------------
  function inputsFields(prefix, cur) {
    const v = (k, d) => val(`${prefix}${k}`, cur?.[k] ?? d);
    const subjects = cur?.subjects ?? [];
    const field = (k, label, control) => {
      const m = mark(prefix, k);
      return `<div class="field${m.cls}"><label for="${prefix}${k}">${label}</label>${control(m.attrs)}${m.msg}</div>`;
    };
    const sel = (k, label, opts, d) => field(k, label, (a) => `<select id="${prefix}${k}" data-k="${prefix}${k}"${a}>${opts.map(([value, text]) => `<option value="${esc(value)}" ${String(v(k, d)) === String(value) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`);
    const num = (k, label, d, min, max) => field(k, label, (a) => `<input id="${prefix}${k}" type="number" min="${min}" max="${max}" data-k="${prefix}${k}" value="${esc(v(k, d))}"${a}>`);
    return `<div class="grid2">
        ${[0, 1, 2].map((i) => field(`subject${i}`, `Subject ${i + 1}${i ? ' (optional)' : ''}`, (a) => `<input id="${prefix}subject${i}" type="text" maxlength="40" data-k="${prefix}subject${i}" value="${esc(val(`${prefix}subject${i}`, subjects[i] ?? ''))}"${a}>`)).join('')}
      </div>
      <div class="grid2">
        ${num('groupCount', 'Number of groups', 4, 1, 12)}
        ${num('sizeMin', 'Smallest group', 3, 2, 8)}
        ${num('sizeMax', 'Largest group', 4, 2, 8)}
        ${num('amount', 'How long', 4, 1, 60)}
        ${sel('unit', 'in', [['lessons', 'lessons'], ['weeks', 'weeks']], 'lessons')}
        ${num('lessonMinutes', 'Minutes per lesson', 45, 30, 120)}
        ${num('ageMin', 'Youngest students (age)', 14, 6, 19)}
        ${num('ageMax', 'Oldest students (age)', 17, 6, 19)}
        ${sel('cefr', 'Language level (if a language is assessed)', [['', 'none'], ...CEFR.map((c) => [c, c])], '')}
        ${sel('language', 'Language of the students’ texts', Object.entries(LANGUAGES), 'en')}
      </div>
      ${field('context', 'Anything about your class or town the plan should use (optional)', (a) => `<textarea id="${prefix}context" rows="2" maxlength="400" data-k="${prefix}context"${a}>${esc(v('context', ''))}</textarea>`)}`;
  }
  function readInputs(prefix, cur) {
    const v = (k, d) => val(`${prefix}${k}`, cur?.[k] ?? d);
    const subjects = cur?.subjects ?? [];
    return {
      subjects: [0, 1, 2].map((i) => val(`${prefix}subject${i}`, subjects[i] ?? '')).map((s) => s.trim()).filter(Boolean),
      groupCount: Number(v('groupCount', 4)), sizeMin: Number(v('sizeMin', 3)), sizeMax: Number(v('sizeMax', 4)),
      unit: v('unit', 'lessons'), amount: Number(v('amount', 4)), lessonMinutes: Number(v('lessonMinutes', 45)),
      ageMin: Number(v('ageMin', 14)), ageMax: Number(v('ageMax', 17)), cefr: v('cefr', '') || null, language: v('language', 'en'),
      context: v('context', ''),
    };
  }
  // The messages sit under the fields; here only a pointer to them (fields with no input of their own are listed).
  const fieldErrors = () => {
    const errors = S.fieldErrors ?? [];
    if (!errors.length) return '';
    const loose = errors.filter((e) => !MARKED_INPUTS.has(inputsOf(e.field)[0]));
    return `<p class="error marked-note" role="alert">Check the fields marked in red above.</p>${loose.length ? `<ul class="error">${loose.map((e) => `<li>${esc(e.message)}</li>`).join('')}</ul>` : ''}`;
  };

  // ---- idea form ----------------------------------------------------------------------------------------------
  function ideaView() {
    const area = (k, label, rows = 2, hint = '') => {
      const m = mark('idea-', k);
      return `<div class="field${m.cls}"><label for="idea-${k}">${label}</label>${hint ? `<span class="muted small">${hint}</span>` : ''}
      <textarea id="idea-${k}" rows="${rows}" maxlength="${IDEA_FIELDS[k]}" data-k="idea-${k}"${m.attrs}>${esc(val(`idea-${k}`))}</textarea>${m.msg}</div>`;
    };
    const pt = mark('idea-', 'productType');
    return `<h1>Start from <span class="hl">your idea</span></h1>
      <p class="muted">Fill in what you know. AI drafts the plan, and you approve or change each step.</p>
      ${creditsLine()}
      <div class="box stack"><h2>Your class</h2>${inputsFields('idea-', { subjects: [] })}</div>
      ${sparkBox()}
      <div class="box stack" id="idea-form"><h2>The idea</h2>
        ${area('challenge', 'The challenge or driving question', 2, 'For example: what does a new student from abroad really need to know?')}
        <div class="field${pt.cls}"><label for="idea-productType">What the groups make</label>
          <select id="idea-productType" data-k="idea-productType"${pt.attrs}>${PRODUCT_TYPES.map((p) => `<option ${val('idea-productType', 'presentation') === p ? 'selected' : ''}>${p}</option>`).join('')}</select>${pt.msg}</div>
        ${area('product', 'Describe the product', 2)}
        ${area('audience', 'Who sees it', 1)}
        ${area('contributions', 'What each subject should bring (optional)', 2)}
        ${area('mustHave', 'Content or skills it must cover (optional)', 2)}
      </div>
      ${S.fieldErrorsAt === 'spark' ? '' : fieldErrors()}
      <p class="row"><button class="btn primary" type="button" data-ideago ${off()} ${canPay('from-idea') ? '' : 'disabled'}>Draft my project</button>
        <span class="muted small">${esc(costLabel('from-idea'))}</span></p>
      ${S.busy === 'idea' ? '<p class="note" role="status">AI is writing your draft. This takes about a minute.</p>' : ''}`;
  }

  /** No idea yet: AI suggests a few ideas for the class above; one of them fills the idea form. */
  function sparkBox() {
    const ideas = S.sparkIdeas ?? [];
    const topic = mark('idea-', 'topic');
    const card = (x, i) => `<li class="spark-idea stack">
        <h3>${esc(x.title)}</h3>
        <p class="dq">${esc(x.challenge)}</p>
        <p><strong>Product (${esc(x.productType)}):</strong> ${esc(x.product)}</p>
        <p><strong>Audience:</strong> ${esc(x.audience)}</p>
        <p class="muted small">${esc(x.contributions)}</p>
        <p><button class="btn sm" type="button" data-usespark="${i}" ${off()}>${S.sparkUsed === i ? 'In the form below' : 'Use this idea'}</button></p>
      </li>`;
    return `<div class="box stack" id="spark"><h2>No idea yet?</h2>
      <p class="muted">AI suggests three project ideas for your class. It uses the subjects and numbers in Your class above, so fill in Subject 1 there first. The idea you pick fills in the form below, and you can change all of it.</p>
      <div class="field${topic.cls}"><label for="idea-topic">A topic or theme (optional)</label><span class="muted small">For example: water, our town, healthy food, the 1980s. Not a subject: subjects go in Your class.</span>
        <input id="idea-topic" type="text" maxlength="${SPARK_TOPIC_MAX}" data-k="idea-topic" value="${esc(val('idea-topic'))}"${topic.attrs}>${topic.msg}</div>
      ${S.fieldErrorsAt === 'spark' ? fieldErrors() : ''}
      <p class="row"><button class="btn sm" type="button" data-spark ${off()} ${canPay('idea-spark') ? '' : 'disabled'}>${ideas.length ? 'Suggest other ideas' : 'Suggest ideas'}</button>
        <span class="muted small">${esc(costLabel('idea-spark'))}</span></p>
      ${S.busy === 'spark' ? '<p class="note" role="status">AI is looking for ideas. This takes a few seconds.</p>' : ''}
      ${ideas.length ? `<ul class="plain spark-ideas">${ideas.map(card).join('')}</ul>` : ''}
    </div>`;
  }

  // ---- tailoring ------------------------------------------------------------------------------------------------
  function stepRow(step, t) {
    const done = (t.done ?? []).includes(step);
    const stale = (t.stale ?? []).includes(step);
    const waiting = t.proposal?.step === step;
    const busy = isRunning(t.running, Date.now());
    const writing = busy && t.running.step === step;
    const action = actionFor(step, { regenerate: done || waiting });
    const status = writing ? '<span class="chip warn">AI is writing</span>' : waiting ? '<span class="chip warn">Waiting for you</span>' : stale ? '<span class="chip bad">Needs a new version</span>' : done ? '<span class="chip ok">Done</span>' : '<span class="chip">Not yet</span>';
    const blocked = t.proposal && !waiting;
    const needIdea = S.p.source === 'idea' && !(t.done ?? []).includes('idea') && step !== 'idea';
    return `<li class="step-row">
      <div><strong>${STEPS[step].n}. ${esc(STEPS[step].label)}</strong> ${status}<br><span class="muted small">${esc(STEP_HELP[step])}</span></div>
      ${waiting || writing ? '' : `<div class="row"><button class="btn sm" type="button" data-step="${step}" ${off()} ${busy || blocked || needIdea || !canPay(action) ? 'disabled' : ''}>${done || stale ? 'Write a new version' : 'Write it'}</button>
        <span class="muted small">${esc(costLabel(action))}</span>
        ${step === 'assessment' && canEditCriteria(t) && !S.critEdit ? `<button class="btn sm" type="button" data-critedit ${off()}>Edit the criteria</button><span class="muted small">free</span>` : ''}</div>`}
    </li>`;
  }

  function partPreview(step, part) {
    const list = (xs) => `<ul>${xs.join('')}</ul>`;
    if (step === 'idea') {
      const b = part.basics;
      return `<p><strong>${esc(b.title)}</strong></p><p class="dq">${esc(b.drivingQuestion)}</p><p>${esc(b.summary)}</p>
        <p><strong>Brief:</strong> ${esc(b.brief)}</p><p><strong>Product:</strong> ${esc(b.product.description)}</p>
        ${partPreview('plan', { phases: part.phases, subjects: b.subjects })}
        <h3>Roles</h3>${list(part.roles.map((r) => `<li><strong>${esc(r.name)}</strong>: ${esc(r.responsibility)}</li>`))}`;
    }
    if (step === 'plan') {
      return `${list(part.subjects.map((s) => `<li><strong>${esc(s.name)}</strong>: ${esc(s.contribution)}</li>`))}
        <ol>${part.phases.map((ph) => `<li><strong>${esc(ph.title)}</strong> · ${ph.lessons} lesson${ph.lessons === 1 ? '' : 's'}<br>${esc(ph.goal)}
          <br><span class="muted small">Milestone: ${esc(ph.milestone.title)} (${ph.milestone.handIn === 'link' ? 'link' : 'in class'}): ${esc(ph.milestone.deliverable)}</span></li>`).join('')}</ol>`;
    }
    if (step === 'groups') {
      return `<p><strong>Brief:</strong> ${esc(part.brief)}</p>
        ${part.briefs.length ? `<h3>Angles</h3>${list(part.briefs.map((b) => `<li><strong>${esc(b.title)}</strong>: ${esc(b.brief)}</li>`))}` : ''}
        <h3>Roles</h3>${list(part.roles.map((r) => `<li><strong>${esc(r.name)}</strong>${r.optional ? ' (larger groups)' : ''}: ${esc(r.responsibility)}</li>`))}`;
    }
    if (step === 'tasks') {
      const phases = S.p.skeleton.phases;
      return phases.map((ph) => `<h3>${esc(ph.title)}</h3>${list(part.tasks.filter((x) => x.phaseId === ph.id).map((x) => `<li><strong>${esc(x.title)}</strong> <span class="muted small">${esc(x.detail)}</span></li>`))}`).join('');
    }
    if (step === 'assessment') {
      const a = part.assessment;
      return `<h3>Criteria</h3>${list(a.criteria.map((c) => `<li><strong>${esc(c.name)}</strong> (${esc(c.subject)}, weight ${c.weight}${c.peer ? ', peers' : ''}): 4 = ${esc(c.levels.find((l) => l.score === 4)?.descriptor)}</li>`))}
        <h3>Self-assessment</h3>${list(a.selfQuestions.map((q) => `<li>${esc(q.text)}</li>`))}
        <h3>About each teammate</h3>${list(a.contributionQuestions.map((q) => `<li>${esc(q.text)}</li>`))}`;
    }
    if (step === 'handouts') {
      return part.handouts.map((h) => `<details class="box"><summary>${esc(h.title)}</summary><div class="md">${markdown(h.body)}</div></details>`).join('')
        + `<h3>Teacher notes</h3><p>${esc(part.teacherNotes.preparation)}</p>`;
    }
    return '';
  }

  function proposalBox(t) {
    const prop = t.proposal;
    if (!prop) return '';
    const regenAction = actionFor(prop.step, { regenerate: true });
    const busy = isRunning(t.running, Date.now()) ? 'disabled' : '';
    return `<div class="box stack proposal" id="proposal">
      <div class="row head"><h2>New: ${esc(STEPS[prop.step].label)}</h2><span class="chip warn">Waiting for you</span></div>
      ${prop.stale?.length ? `<p class="note">If you use this, ${prop.stale.map((s) => STEPS[s].label.toLowerCase()).join(', ')} will need a new version.</p>` : ''}
      <div class="stack preview">${partPreview(prop.step, prop.part)}</div>
      <div class="field"><label for="note">Want something different? Say what (optional)</label>
        <input id="note" type="text" maxlength="300" data-k="note" value="${esc(val('note'))}"></div>
      <div class="row"><button class="btn primary sm" type="button" data-accept ${off()} ${busy}>Use this</button>
        <button class="btn sm" type="button" data-step="${prop.step}" ${off()} ${busy} ${canPay(regenAction) ? '' : 'disabled'}>Write a new version (${esc(costLabel(regenAction))})</button>
        <button class="link-btn" type="button" data-discard ${off()} ${busy}>Discard</button></div>
    </div>`;
  }

  function tailorSection() {
    const t = S.p.tailor ?? { done: TAILOR_STEPS, stale: [] };
    const steps = S.p.source === 'idea' ? ['idea', ...TAILOR_STEPS] : TAILOR_STEPS;
    const problems = launchProblems(S.p.skeleton);
    const missing = Object.keys(problems);
    const running = isRunning(t.running, Date.now());
    return `<div class="box stack">
      <h2>Fit it to <span class="hl">your class</span></h2>
      <p class="muted">${S.p.source === 'idea' ? 'Run the steps in order. You approve each one.' : 'The template works as it is. To fit it to your class, give your numbers and let AI rewrite the steps you want.'}</p>
      ${creditsLine()}
      ${running ? `<p class="note" role="status">AI is writing: ${esc(STEPS[t.running.step]?.label ?? '')}. This takes about a minute. You can leave this page; the result waits here.</p>` : ''}
      <details ${S.p.source === 'idea' || S.openInputs ? 'open' : ''}><summary>Your class: subjects, groups, time, level, language</summary>
        <div class="stack">${inputsFields('ti-', t.inputs)}${fieldErrors()}
        <p><button class="btn sm" type="button" data-saveinputs ${off()} ${t.proposal || running ? 'disabled' : ''}>Save these numbers</button></p></div></details>
      <ul class="plain steps">${steps.map((s) => stepRow(s, t)).join('')}</ul>
      ${missing.length ? `<p class="note">Before you launch: ${missing.map((s) => esc(STEPS[s]?.label ?? s)).join(', ')} still need${missing.length === 1 ? 's' : ''} work.</p>` : ''}
    </div>${proposalBox(t)}${criteriaEditor()}`;
  }

  // ---- criteria by hand (free, before launch) ---------------------------------------------------------------------
  const CRIT_MAX = 8; const CRIT_MIN = 3;
  const canEditCriteria = (t) => S.p.skeleton.assessment.selfQuestions.length > 0 && !['assessment', 'idea'].includes(t.proposal?.step)
    && !(isRunning(t.running, Date.now()) && ['assessment', 'idea'].includes(t.running.step));
  const blankCriterion = () => ({ id: '', name: '', subject: 'all', weight: 1, peer: false, levels: ['', '', '', ''] });
  const toRows = (criteria) => criteria.map((c) => ({
    id: c.id, name: c.name, subject: c.subject, weight: c.weight, peer: c.peer,
    levels: [1, 2, 3, 4].map((n) => c.levels.find((l) => l.score === n)?.descriptor ?? ''),
  }));
  function critErrorText(e) {
    const m = e.path.match(/^assessment\.criteria\[(\d+)\](?:\.levels\[(\d+)\])?(?:\.(\w+))?/);
    const msg = e.message === 'empty' ? 'write something here' : e.message;
    if (!m) return /items/.test(e.message) ? `Keep ${CRIT_MIN}-${CRIT_MAX} criteria.` : `${msg[0].toUpperCase()}${msg.slice(1)}.`;
    const field = m[2] !== undefined ? `level ${Number(m[2]) + 1}` : m[3] && m[3] !== 'levels' ? m[3] : '';
    return `Criterion ${Number(m[1]) + 1}${field ? `, ${field}` : ''}: ${msg}.`;
  }
  function criteriaEditor() {
    const rows = S.critEdit;
    if (!rows) return '';
    const subjects = ['all', ...S.p.skeleton.basics.subjects.map((s) => s.name)];
    const levelLabel = ['1 (lowest)', '2', '3', '4 (highest)'];
    return `<div class="box stack" id="crit-edit">
      <h2>Edit the criteria</h2>
      <p class="muted">Free, before launch. ${CRIT_MIN}-${CRIT_MAX} criteria; every level needs a description. At least one criterion is scored by the other groups in the gallery round. Each teacher scores the criteria of their own subject; "All subjects" is scored by the lead teacher.</p>
      ${rows.map((c, i) => `<fieldset class="crit-edit stack"><legend>Criterion ${i + 1}</legend>
        <div class="field"><label for="ce-${i}-name">Name</label><input id="ce-${i}-name" type="text" maxlength="60" data-ce="${i}.name" value="${esc(c.name)}"></div>
        <div class="grid2">
          <div class="field"><label for="ce-${i}-subject">Subject</label><select id="ce-${i}-subject" data-ce="${i}.subject">${subjects.map((s) => `<option value="${esc(s)}" ${c.subject === s ? 'selected' : ''}>${esc(s === 'all' ? 'All subjects' : s)}</option>`).join('')}</select></div>
          <div class="field"><label for="ce-${i}-weight">Weight</label><select id="ce-${i}-weight" data-ce="${i}.weight">${[1, 2, 3].map((w) => `<option value="${w}" ${Number(c.weight) === w ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
        </div>
        <label class="check"><input id="ce-${i}-peer" type="checkbox" data-ce="${i}.peer" ${c.peer ? 'checked' : ''}> Peers score it too</label>
        ${c.levels.map((d, j) => `<div class="field"><label for="ce-${i}-l${j}">Level ${levelLabel[j]}</label><textarea id="ce-${i}-l${j}" rows="2" maxlength="240" data-ce="${i}.levels.${j}">${esc(d)}</textarea></div>`).join('')}
        ${rows.length > CRIT_MIN ? `<p><button class="link-btn danger" type="button" data-critremove="${i}" ${off()}>Remove this criterion</button></p>` : ''}
      </fieldset>`).join('')}
      ${rows.length < CRIT_MAX ? `<p><button class="btn sm" type="button" data-critadd ${off()}>Add a criterion</button></p>` : ''}
      ${S.critErrors?.length ? `<ul class="error">${S.critErrors.map((e) => `<li>${esc(critErrorText(e))}</li>`).join('')}</ul>` : ''}
      <div class="row"><button class="btn primary sm" type="button" data-critsave ${off()}>Save the criteria</button>
        <button class="btn sm" type="button" data-critcancel ${off()}>Cancel</button></div>
    </div>`;
  }
  /** Typing in the editor: rows live in S.critEdit (rows are added and removed, so not in the drafts). */
  function onInput(el) {
    // Typing in a marked field takes its mark off (the check runs again on the next click).
    if (el.getAttribute?.('aria-invalid') === 'true') {
      const e = errorFor(String(el.id ?? '').replace(/^(idea-|ti-)/, ''));
      if (e) {
        S.fieldErrors = S.fieldErrors.filter((x) => x !== e);
        for (const k of inputsOf(e.field)) {
          for (const node of document.querySelectorAll(`#idea-${k}, #ti-${k}`)) {
            node.removeAttribute('aria-invalid'); node.removeAttribute('aria-describedby');
            const f = node.closest('.field');
            f?.classList.remove('invalid'); f?.querySelector('.field-error')?.remove();
          }
        }
        if (!S.fieldErrors.some((x) => MARKED_INPUTS.has(inputsOf(x.field)[0]))) document.querySelectorAll('.marked-note').forEach((n) => n.remove());
      }
    }
    const path = el.dataset?.ce;
    if (!path || !S.critEdit) return;
    const [i, field, j] = path.split('.');
    const row = S.critEdit[Number(i)];
    if (!row) return;
    if (field === 'levels') row.levels[Number(j)] = el.value;
    else if (field === 'peer') row.peer = el.checked;
    else if (field === 'weight') row.weight = Number(el.value);
    else row[field] = el.value;
  }

  // ---- final feedback ------------------------------------------------------------------------------------------
  function feedbackSection(g) {
    const draft = S.fbDrafts?.find((d) => d.id === g.id);
    const members = S.students.filter((s) => s.groupId === g.id);
    const canEdit = ctx.lead() && ['assessing', 'closed'].includes(S.p.status);
    if (!ctx.lead()) return '';
    const action = 'final-feedback';
    const head = `<div class="row head"><h3>Written feedback</h3>${draft?.approvedAt ? '<span class="chip ok">Students see it</span>' : draft ? '<span class="chip warn">Draft</span>' : ''}</div>`;
    if (!draft) {
      return `<div class="stack fb">${head}<p class="muted small">AI drafts a text for the group and a paragraph for each member from the scores, hand-ins and ratings. You edit it before the students see it.</p>
        ${S.p.status === 'assessing' ? `<p class="row"><button class="btn sm" type="button" data-fbdraft="${g.id}" ${off()} ${canPay(action) && members.length ? '' : 'disabled'}>Draft the feedback</button><span class="muted small">${esc(costLabel(action))}</span></p>` : ''}</div>`;
    }
    const k = (x) => `fb-${g.id}-${x}`;
    const memberText = (sid) => draft.members?.find((m) => m.sid === sid)?.text ?? '';
    return `<div class="stack fb">${head}
      <div class="field"><label for="${k('group')}">To the group</label><textarea id="${k('group')}" rows="4" maxlength="1200" data-k="${k('group')}" ${canEdit ? '' : 'disabled'}>${esc(val(k('group'), draft.group ?? ''))}</textarea></div>
      ${members.map((m) => `<div class="field"><label for="${k(m.id)}">To ${esc(m.nickname)} only</label><textarea id="${k(m.id)}" rows="3" maxlength="800" data-k="${k(m.id)}" ${canEdit ? '' : 'disabled'}>${esc(val(k(m.id), memberText(m.id)))}</textarea></div>`).join('')}
      ${canEdit ? `<p class="row"><button class="btn primary sm" type="button" data-fbapprove="${g.id}" ${off()}>${draft.approvedAt ? 'Update what students see' : 'Show it to the students'}</button>
        ${S.p.status === 'assessing' ? `<button class="btn sm" type="button" data-fbdraft="${g.id}" ${off()} ${canPay(action) ? '' : 'disabled'}>New draft (${esc(costLabel(action))})</button>` : ''}</p>` : ''}
    </div>`;
  }

  // ---- buttons ---------------------------------------------------------------------------------------------------
  const errorsFrom = (e, at = '') => { S.fieldErrors = e?.details?.errors ?? e?.errors ?? []; S.fieldErrorsAt = at; if (S.fieldErrors.length) focusFirstError(); };
  const leaveIdeaForm = (projectId) => { clear('idea-'); S.sparkIdeas = null; S.sparkUsed = null; ctx.openProject(projectId, 'setup'); };
  function onClick(d) {
    if ('spark' in d) {
      const spark = { ...readInputs('idea-', { subjects: [] }), topic: val('idea-topic') };
      const check = checkSpark(spark);
      if (!check.ok) { refuse(check.errors, 'spark'); return true; }
      act('spark', async () => {
        S.fieldErrors = [];
        try {
          const r = await call('plIdeaSpark', { spark }, { timeout: AI_WAIT_MS });
          S.sparkIdeas = r.ideas; S.sparkUsed = null;
        } catch (e) { errorsFrom(e, 'spark'); throw e; }
      });
      return true;
    }
    if ('usespark' in d) {
      const i = Number(d.usespark);
      const x = S.sparkIdeas?.[i];
      if (!x) return true;
      for (const k of Object.keys(IDEA_FIELDS)) ctx.D[`idea-${k}`] = x[k];
      ctx.D['idea-productType'] = x.productType;
      S.sparkUsed = i; render();
      setTimeout(() => document.getElementById('idea-form')?.scrollIntoView({ behavior: 'smooth' }), 50);
      return true;
    }
    if ('ideago' in d) {
      const inputs = readInputs('idea-', { subjects: [] });
      const idea = { ...inputs, productType: val('idea-productType', 'presentation') };
      for (const k of Object.keys(IDEA_FIELDS)) idea[k] = val(`idea-${k}`);
      const check = checkIdea(idea);
      if (!check.ok) { refuse(check.errors, 'idea'); return true; }
      const projectId = newProjectId();
      act('idea', async () => {
        S.fieldErrors = [];
        try {
          await call('plCreateFromIdea', { idea, projectId, timeZone: ctx.tz() }, { timeout: AI_WAIT_MS });
        } catch (e) {
          // The browser stopped waiting, but the project exists: the draft arrives there.
          if (stoppedWaiting(e) && S.projects.some((p) => p.id === projectId)) { leaveIdeaForm(projectId); return; }
          errorsFrom(e, 'idea'); throw e;
        }
        leaveIdeaForm(projectId);
      });
      return true;
    }
    if ('saveinputs' in d) {
      const inputs = readInputs('ti-', S.p.tailor?.inputs);
      const check = checkInputs(inputs);
      if (!check.ok) { refuse(check.errors, 'inputs'); return true; }
      act('inputs', async () => {
        S.fieldErrors = [];
        try {
          const r = await call('plTailorInputs', { projectId: S.pid, inputs });
          clear('ti-'); S.flash = r.stale?.length ? `Saved. Needs a new version: ${r.stale.map((s) => STEPS[s].label).join(', ')}.` : 'Saved.';
        } catch (e) { errorsFrom(e); throw e; }
      });
      return true;
    }
    if (d.step) {
      act('step', async () => {
        try {
          await call('plTailorStep', { projectId: S.pid, step: d.step, note: val('note') }, { timeout: AI_WAIT_MS });
        } catch (e) {
          if (stoppedWaiting(e) && isRunning(S.p?.tailor?.running, Date.now())) { S.flash = errorText({ reason: 'still-writing' }); return; }
          throw e;
        }
        clear('note');
        setTimeout(() => document.getElementById('proposal')?.scrollIntoView({ behavior: 'smooth' }), 50);
      });
      return true;
    }
    if ('critedit' in d) {
      S.critEdit = toRows(S.p.skeleton.assessment.criteria); S.critErrors = [];
      render(); setTimeout(() => document.getElementById('crit-edit')?.scrollIntoView({ behavior: 'smooth' }), 50);
      return true;
    }
    if ('critcancel' in d) { S.critEdit = null; S.critErrors = []; render(); return true; }
    if ('critadd' in d) { S.critEdit.push(blankCriterion()); render(); return true; }
    if (d.critremove !== undefined) { S.critEdit.splice(Number(d.critremove), 1); S.critErrors = []; render(); return true; }
    if ('critsave' in d) {
      act('crit', async () => {
        S.critErrors = [];
        try {
          await call('plEditCriteria', { projectId: S.pid, criteria: S.critEdit });
          S.critEdit = null; S.flash = 'Criteria saved.';
        } catch (e) { S.critErrors = e?.details?.errors ?? []; throw e; }
      });
      return true;
    }
    if ('accept' in d) { act('accept', async () => { const r = await call('plTailorDecide', { projectId: S.pid, accept: true }); clear('note'); S.flash = r.stale?.length ? `Used. Now write a new version of: ${r.stale.map((s) => STEPS[s].label).join(', ')}.` : 'Used.'; }); return true; }
    if ('discard' in d) { act('discard', () => call('plTailorDecide', { projectId: S.pid, accept: false })); return true; }
    if (d.fbdraft) {
      act('fbdraft', async () => {
        try {
          await call('plFeedbackDraft', { projectId: S.pid, groupId: d.fbdraft }, { timeout: AI_WAIT_MS });
        } catch (e) {
          if (e?.reason === 'timeout') { S.flash = errorText({ reason: 'still-writing' }); return; }
          throw e;
        }
        clear(`fb-${d.fbdraft}-`);
      });
      return true;
    }
    if (d.fbapprove) {
      const g = d.fbapprove; const k = (x) => `fb-${g}-${x}`;
      const draft = S.fbDrafts?.find((x) => x.id === g);
      const members = S.students.filter((s) => s.groupId === g).map((m) => ({ sid: m.id, text: val(k(m.id), draft?.members?.find((x) => x.sid === m.id)?.text ?? '') }));
      act('fbapprove', async () => { await call('plFeedbackApprove', { projectId: S.pid, groupId: g, group: val(k('group'), draft?.group ?? ''), members }); S.flash = 'The students see the feedback now.'; });
      return true;
    }
    return false;
  }

  return { creditsLine, ideaView, tailorSection, feedbackSection, onClick, onInput };
}

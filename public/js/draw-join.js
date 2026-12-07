// Team draw, the phone side (SPEC 9b): /draw.html?code=XXXXXX (the QR code). A student types a nickname and
// waits; while the teacher draws, the pot shakes; once the teacher saves, the phone turns its card over and
// shows the team. No account: the entry is kept on this device (localStorage) and checked with the device
// id on every poll. Its own named Firebase app; only the plDrawJoin and plDrawStatus callables.
import { firebase } from './firebase.js';
import { esc, header, errorText, drafts, keepFocus } from './ui.js';
import { normalizeCode, CODE_RE } from '/engines/project.js';
import { confetti, sounds, teamColor } from './draw-show.js';

const $app = document.getElementById('app');
const fb = firebase('draw');
const { val } = drafts($app);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* not available */ } },
};
// The same device id as the project join page: one per browser.
function deviceId() {
  let id = store.get('pl:device');
  if (!id || !/^[A-Za-z0-9_-]{16,100}$/.test(id)) {
    const b = crypto.getRandomValues(new Uint8Array(24));
    id = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    store.set('pl:device', id);
  }
  return id;
}

const urlCode = normalizeCode(new URLSearchParams(location.search).get('code') ?? '');
const saved = JSON.parse(store.get('pl:draw') || 'null');
const S = {
  entry: saved && (!urlCode || saved.code === urlCode) ? saved : null, // { code, drawId, entrantId, nickname }
  info: null, busy: false, error: '', editing: false, revealed: false,
};
let timer = null;

function render() { keepFocus($app, () => { $app.innerHTML = `${header(S.entry ? `<span class="who">${esc(S.entry.nickname)}</span>` : '')}<main class="signin draw-phone">${view()}</main>`; }); }

function formView() {
  const code = val('code', urlCode || S.entry?.code || '');
  return `<div class="box signin-card">
      <h1>Team draw</h1>
      <p class="signin-lead">Type a nickname your teacher will know. Then wait: your team appears here.</p>
      ${S.error ? `<p class="error" role="alert">${esc(S.error)}</p>` : ''}
      <div class="field"><label for="d-code">Code</label><input id="d-code" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" maxlength="8" data-k="code" value="${esc(code)}"></div>
      <div class="field"><label for="d-nick">Nickname</label><input id="d-nick" type="text" autocomplete="nickname" maxlength="20" data-k="nick" value="${esc(val('nick', S.entry?.nickname ?? ''))}"></div>
      <button class="btn primary" type="button" data-join ${S.busy ? 'disabled' : ''}>Join the draw</button>
      ${S.editing ? '<button class="link-btn" type="button" data-canceledit>Keep my nickname</button>' : ''}
    </div>`;
}

function waitView(i) {
  const drawing = i?.status === 'drawn';
  return `<div class="box signin-card phone-wait">
      <div class="phone-pot${drawing ? ' shaking' : ''}" aria-hidden="true"><span class="name-sticker">${esc(S.entry.nickname)}</span></div>
      <h1>${drawing ? 'The teams are being drawn' : 'You are in'}</h1>
      <p class="signin-lead">${drawing ? 'Your teacher is looking at the teams. Your team appears here in a moment.' : 'Wait for your teacher to draw the teams. Keep this page open.'}</p>
      <p class="dots" aria-hidden="true"><i></i><i></i><i></i></p>
      ${S.error ? `<p class="error" role="alert">${esc(S.error)}</p>` : ''}
      ${!drawing ? '<button class="link-btn" type="button" data-edit>Change my nickname</button>' : ''}
    </div>`;
}

function teamView(i) {
  const t = i.team;
  const anim = !S.revealed;
  return `<div class="team-reveal${anim ? ' animate' : ''}">
      <p class="reveal-kicker">Your team</p>
      <div class="flip"><div class="flip-inner">
        <div class="flip-back box" aria-hidden="true"><span>?</span></div>
        <div class="flip-front box t-${teamColor(t.index)}"><h1>${esc(t.name)}</h1></div>
      </div></div>
      <ul class="plain reveal-members">${t.members.map((m, k) => `<li class="name-sticker${m === S.entry.nickname ? ' me' : ''}" style="--k:${k}">${esc(m)}${m === S.entry.nickname ? ' <span class="small">(you)</span>' : ''}</li>`).join('')}</ul>
      <p class="muted small">Keep this nickname. If your teacher puts these teams into a Potluck project, join it with the same nickname and you are in this team there too.</p>
    </div>`;
}

function view() {
  if (!S.entry || S.editing) return formView();
  const i = S.info;
  if (i?.gone) return `<div class="box signin-card"><h1>Team draw</h1><p class="error">${esc(S.error)}</p><button class="btn" type="button" data-again>Join a draw</button></div>`;
  if (i?.status === 'saved' && i.team) return teamView(i);
  if (i?.status === 'saved') return '<div class="box signin-card"><h1>The teams are ready</h1><p class="signin-lead">You are not in any team. Tell your teacher.</p></div>';
  return waitView(i);
}

async function poll() {
  clearTimeout(timer);
  if (!S.entry || S.editing) return;
  if (document.visibilityState === 'visible') {
    try {
      const prev = S.info?.status;
      S.info = await fb.call('plDrawStatus', { drawId: S.entry.drawId, entrantId: S.entry.entrantId, deviceId: deviceId() });
      S.error = '';
      if (S.info.nickname && S.info.nickname !== S.entry.nickname) { S.entry.nickname = S.info.nickname; store.set('pl:draw', JSON.stringify(S.entry)); }
      const seen = store.get('pl:drawSeen') === S.entry.drawId;
      if (S.info.status === 'saved' && S.info.team) {
        S.revealed = seen;
        render();
        if (!seen) { store.set('pl:drawSeen', S.entry.drawId); celebrate(); }
        return; // the teams are final: no more polling
      }
      if (prev !== S.info.status || !prev) render();
    } catch (e) {
      if (['draw-gone', 'not-in-draw'].includes(e.reason)) {
        S.error = errorText(e);
        if (e.reason === 'not-in-draw') { S.editing = true; render(); return; }
        S.info = { gone: true }; store.set('pl:draw', null); render(); return;
      }
    }
  }
  timer = setTimeout(poll, 3000);
}

function celebrate() {
  setTimeout(() => { sounds.fanfare(); confetti({ count: 90 }); }, 900);
}

async function join() {
  const code = normalizeCode(val('code', urlCode || S.entry?.code || ''));
  const nickname = val('nick', S.entry?.nickname ?? '').trim();
  S.error = '';
  if (!CODE_RE.test(code)) { S.error = errorText({ reason: 'bad-draw-code' }); render(); return; }
  S.busy = true; render();
  try {
    const r = await fb.call('plDrawJoin', { code, nickname, deviceId: deviceId() });
    S.entry = { code, drawId: r.drawId, entrantId: r.entrantId, nickname: r.nickname };
    store.set('pl:draw', JSON.stringify(S.entry));
    S.editing = false; S.info = null;
    sounds.pop();
    if (!urlCode || urlCode !== code) history.replaceState(null, '', `${location.pathname}?code=${code}`);
  } catch (e) { S.error = errorText(e); }
  S.busy = false; render();
  poll();
}

$app.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if ('join' in d) join();
  if ('edit' in d) { clearTimeout(timer); S.editing = true; S.error = ''; render(); }
  if ('canceledit' in d) { S.editing = false; S.error = ''; render(); poll(); }
  if ('again' in d) { S.entry = null; S.info = null; S.error = ''; render(); }
});
$app.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); join(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });

render();
poll();

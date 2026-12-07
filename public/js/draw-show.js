// The team draw show (teacher's projector, SPEC 9b): a full-screen layer over the page, so the page's own
// re-renders never touch it. The names shake in the pot during a 3-2-1 countdown, then fly one by one into
// their team cards (faster and faster), a tick on every landing, confetti and a short fanfare at the end.
// Skip ends it at once; with "reduce motion" on the result shows without the show. Sounds come from the
// Web Audio API (no files) and can be turned off. Also exports the confetti and sound for the phone page.
import { esc } from './ui.js';

const TEAM_COLORS = ['honey', 'lettuce', 'butter', 'blush', 'cream', 'white'];
export const teamColor = (i) => TEAM_COLORS[i % TEAM_COLORS.length];
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const rnd = (a, b) => a + Math.random() * (b - a);

// ---- sound ------------------------------------------------------------------------------------------------
const SOUND_KEY = 'pl:drawSound';
let ctx = null;
function audio() {
  if (!soundOn()) return null;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}
export function soundOn() { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } }
export function setSound(on) { try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* storage off */ } }
function tone(freq, { at = 0, len = 0.08, type = 'triangle', gain = 0.18 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(a.destination);
  o.start(t); o.stop(t + len + 0.02);
}
let noise = null;
function snare(at = 0, gain = 0.12) {
  const a = audio();
  if (!a) return;
  if (!noise) {
    noise = a.createBuffer(1, a.sampleRate * 0.2, a.sampleRate);
    const ch = noise.getChannelData(0);
    for (let i = 0; i < ch.length; i += 1) ch[i] = Math.random() * 2 - 1;
  }
  const t = a.currentTime + at;
  const src = a.createBufferSource(); const f = a.createBiquadFilter(); const g = a.createGain();
  src.buffer = noise; f.type = 'highpass'; f.frequency.value = 1200;
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t); src.stop(t + 0.1);
}
export const sounds = {
  roll(seconds) { for (let s = 0; s < seconds; s += 0.055) snare(s, 0.05 + (s / seconds) * 0.1); },
  count(n) { tone(n === 0 ? 880 : 520, { len: 0.14, type: 'square', gain: 0.08 }); },
  tick(i, total) { tone(420 * 2 ** ((i / Math.max(1, total - 1)) * 1.5), { len: 0.07 }); },
  fanfare() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, { at: i * 0.11, len: i === 3 ? 0.6 : 0.16, type: 'square', gain: 0.07 })); },
  pop() { tone(660, { len: 0.06, gain: 0.08 }); },
};

// ---- confetti -----------------------------------------------------------------------------------------------
/** Paper confetti (brand colours, ink outline) falling over the whole screen; removes itself. */
export function confetti({ count = 140, host = document.body } = {}) {
  if (reduced()) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  const colors = ['tomato', 'honey', 'lettuce', 'butter', 'blush', 'white'];
  let longest = 0;
  for (let i = 0; i < count; i += 1) {
    const p = document.createElement('i');
    p.className = `c-${colors[i % colors.length]}${i % 3 === 0 ? ' long' : ''}`;
    const x = rnd(0, 100); const drift = rnd(-18, 18); const dur = rnd(1800, 3400); const delay = rnd(0, 500);
    p.style.left = `${x}vw`;
    layer.append(p);
    p.animate([
      { transform: `translate(0, -10vh) rotate(${rnd(0, 360)}deg)` },
      { transform: `translate(${drift}vw, 110vh) rotate(${rnd(540, 1440)}deg)` },
    ], { duration: dur, delay, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'both' });
    longest = Math.max(longest, dur + delay);
  }
  host.append(layer);
  setTimeout(() => layer.remove(), longest + 100);
}

// ---- the show ----------------------------------------------------------------------------------------------
/**
 * Plays the draw. teams: [{ name, members: [nickname] }]. Resolves when the teacher closes the layer.
 * Returns { done: Promise, skip() }.
 */
export function playShow({ title, teams }) {
  const all = teams.flatMap((t, ti) => t.members.map((name) => ({ name, ti })));
  // dealt round by round, so every team fills up at the same pace
  const order = [];
  const longest = Math.max(0, ...teams.map((t) => t.members.length));
  for (let k = 0; k < longest; k += 1) teams.forEach((t, ti) => { if (t.members[k] !== undefined) order.push({ name: t.members[k], ti, k }); });
  const big = all.length > 36 ? 'xs' : all.length > 24 ? 'sm' : '';

  const el = document.createElement('div');
  el.className = `show ${big}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', `Team draw: ${title}`);
  el.innerHTML = `
    <div class="show-top"><span class="show-title">${esc(title)}</span>
      <span class="row"><button class="btn sm" type="button" data-showsound aria-pressed="${soundOn()}">${soundOn() ? 'Sound on' : 'Sound off'}</button>
      <button class="btn sm" type="button" data-showskip>Skip</button></span></div>
    <div class="show-pot"><div class="pot">${all.map((x, i) => `<span class="pot-name" data-i="${i}">${esc(x.name)}</span>`).join('')}
      <span class="pot-count" aria-hidden="true"></span></div></div>
    <div class="show-teams" style="--cols:${Math.min(teams.length, teams.length > 8 ? 6 : 4)}">${teams.map((t, ti) => `<section class="show-team t-${teamColor(ti)}" data-team="${ti}">
      <h3>${esc(t.name)}</h3><ol class="slots">${t.members.map((m, k) => `<li data-slot="${ti}-${k}">${esc(m)}</li>`).join('')}</ol></section>`).join('')}</div>
    <div class="show-done" hidden><p class="show-stamp">Teams are ready</p>
      <button class="btn primary" type="button" data-showclose>See the teams</button></div>`;
  document.body.append(el);
  document.body.classList.add('show-open');

  const pot = el.querySelector('.pot');
  const stickers = [...el.querySelectorAll('.pot-name')];
  // the names lie scattered in the round pot
  const place = (s) => {
    const a = rnd(0, Math.PI * 2); const r = Math.sqrt(Math.random()) * 34;
    s.style.left = `${50 + Math.cos(a) * r}%`; s.style.top = `${50 + Math.sin(a) * r * 0.8}%`;
    s.style.setProperty('--r', `${rnd(-14, 14)}deg`);
  };
  stickers.forEach(place);

  let stopped = false;
  const anims = [];
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  const finish = () => {
    if (el.querySelector('.show-done').hidden === false) return;
    stopped = true;
    anims.forEach((a) => a.cancel());
    el.querySelectorAll('.flyer').forEach((f) => f.remove());
    el.querySelectorAll('.slots li').forEach((li) => li.classList.add('in'));
    pot.classList.add('empty');
    el.classList.add('finished');
    el.querySelector('.show-done').hidden = false;
    el.querySelector('[data-showclose]').focus();
  };
  const close = () => { el.remove(); document.body.classList.remove('show-open'); resolveDone(); };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('showskip' in b.dataset) finish();
    if ('showclose' in b.dataset) close();
    if ('showsound' in b.dataset) {
      setSound(!soundOn());
      b.setAttribute('aria-pressed', String(soundOn())); b.textContent = soundOn() ? 'Sound on' : 'Sound off';
    }
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') (el.classList.contains('finished') ? close : finish)(); });
  el.querySelector('[data-showskip]').focus();

  async function run() {
    if (reduced()) { finish(); return; }
    // 1. shake: the names tumble in the pot while 3, 2, 1 counts down
    const shake = stickers.map((s) => s.animate(
      Array.from({ length: 5 }, () => ({ transform: `translate(${rnd(-60, 60)}px, ${rnd(-40, 40)}px) rotate(${rnd(-40, 40)}deg)` })),
      { duration: rnd(500, 800), iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' },
    ));
    anims.push(...shake, pot.animate([{ transform: 'rotate(-3deg)' }, { transform: 'rotate(3deg)' }], { duration: 120, iterations: Infinity, direction: 'alternate' }));
    sounds.roll(2.6);
    const count = el.querySelector('.pot-count');
    for (const n of [3, 2, 1]) {
      if (stopped) return;
      count.textContent = n;
      sounds.count(n);
      anims.push(count.animate([{ transform: 'scale(2.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.35 }, { transform: 'scale(.9)', opacity: 0 }], { duration: 850, easing: 'ease-out', fill: 'both' }));
      await wait(860);
    }
    if (stopped) return;
    count.textContent = '';
    sounds.count(0);
    anims.forEach((a) => a.cancel()); // the names settle back in the pot
    anims.length = 0;
    // 2. deal: each name flies from the pot to its slot, a little faster every time
    const used = new Set();
    const N = order.length;
    for (let i = 0; i < N; i += 1) {
      if (stopped) return;
      const { name, ti, k } = order[i];
      const src = stickers.find((s, j) => !used.has(j) && all[j].name === name && all[j].ti === ti);
      used.add(stickers.indexOf(src));
      fly(src, el.querySelector(`[data-slot="${ti}-${k}"]`), el.querySelector(`[data-team="${ti}"]`), i, N);
      await wait(130 + 420 * (1 - i / Math.max(1, N - 1)) ** 2);
    }
    await wait(750);
    if (stopped) return;
    // 3. finale
    sounds.fanfare();
    confetti({ host: el });
    finish();
  }

  function fly(src, slot, card, i, N) {
    const from = src.getBoundingClientRect();
    const to = slot.getBoundingClientRect();
    const f = document.createElement('span');
    f.className = `flyer t-${teamColor(Number(card.dataset.team))}`;
    f.textContent = src.textContent;
    Object.assign(f.style, { left: `${from.left}px`, top: `${from.top}px` });
    el.append(f);
    src.style.visibility = 'hidden';
    const dx = to.left - from.left; const dy = to.top - from.top;
    const lift = Math.min(-60, dy * 0.3 - 90);
    const spin = rnd(-1, 1) > 0 ? 360 : -360;
    const a = f.animate([
      { transform: 'translate(0,0) rotate(0) scale(1)' },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + lift}px) rotate(${spin / 2}deg) scale(1.5)`, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg) scale(1)` },
    ], { duration: 620, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'forwards' });
    anims.push(a);
    a.onfinish = () => {
      f.remove();
      slot.classList.add('in');
      sounds.tick(i, N);
      anims.push(slot.animate([{ transform: 'scale(1.35) rotate(-4deg)' }, { transform: 'scale(1) rotate(0)' }], { duration: 260, easing: 'ease-out' }));
      anims.push(card.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(0,-6px)' }, { transform: 'translate(0,0)' }], { duration: 220 }));
    };
  }

  run();
  return { done, skip: finish };
}

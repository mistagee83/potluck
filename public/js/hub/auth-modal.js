// COPY of D:/dev/Edtechhub/shared/auth-modal.js (Mr. Andrew's EdTech Hub). Do not edit here: change the Hub's file,
// then run `npm run sync:hub` in this repo.
// Közös belépő- és regisztrációs modál (2026-11-30, jogász + tulajdonosi döntés: mindenhol ugyanúgy néz ki).
// Forrás: a hub repója (shared/auth-modal.js); az appokba másolat kerül a shared/sso.js mellé (WR
// scripts/hub-masolat.mjs, QotD scripts/hub-copy.mjs, a többi scripts/sync-hub.mjs) – változtatni CSAK itt.
// Spec: „Egy fiók, közös belépés” → „Belépő-modál és hozzájárulás”.
//
// Firebase-importot nem tartalmaz (a WR 10.12-es, a többi 12.6-os SDK-t használ): a hívó adja be az Auth-
// példányát és a firebase-auth modul névterét (`fa`), a hub callable-jeit (`call`) és két olvasót.
//
//   const modal = createAuthModal({ app: 'qotd', auth, fa, call, readUser, readLegal });
//   onAuthStateChanged(auth, async (u) => { if (!(await modal.guard(u))) return showSignedOut(); … });
//   button.onclick = () => modal.open({ mode: 'signin' });
//
// Fülek: „Sign in” (Google, e-mail + jelszó, elfelejtett jelszó; jelölőnégyzet nincs) és „Create account”
// (két kötelező és egy hírlevél-pipa, mind alapból üres; a Google-gomb is csak a két kötelező után működik).
// guard(user): a belépett fióknál a users/{uid}.consent-et a settings/legal verzióihoz méri; ha hiányzik vagy
// régi, a modál a be nem zárható hozzájárulási lépésre vált. Elutasítás: új fiók → törlés (declineConsent),
// meglévő fiók → kijelentkezés. A nyomot a hub acceptConsent callable-je írja.

import { HUB_ORIGIN, AUTH_ERRORS, authErrorText, isEmail } from './sso.js';
import {
  privacyConsentHtml, termsConsentHtml, newsletterConsentHtml, currentVersions, consentMissing, everAccepted,
  PRIVACY_URL, TERMS_URL,
} from './consent-texts.js';

const PENDING_KEY = 'mah.signupConsent';
const PENDING_TTL_MS = 15 * 60 * 1000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// A Create account fülön megadott hozzájárulás a belépés után ér célba (Google-ablak, átirányítás, e-mailes
// fiók): addig a munkamenet tárolójában vár, legfeljebb 15 percig.
function savePending(p) {
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...p, t: Date.now() })); } catch { /* privát mód */ }
}
function takePending() {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return p && Date.now() - p.t < PENDING_TTL_MS ? p : null;
  } catch { return null; }
}
function clearPending() { try { sessionStorage.removeItem(PENDING_KEY); } catch { /* privát mód */ } }

const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4 6.8-10 6.8-17.2z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.3.8-4.7l-7.8-6.1C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>`;

// A hub design systemje a modálra szűkítve (shared/tokens.css értékei), hogy az app saját stílusa ne írja felül.
const CSS = `
.mah-auth{--g:#23423A;--dg:#17302A;--y:#F2C14E;--cr:#FBF6EA;--sand:#E8DFC8;--muted:#4E5F59;
  --ok-bg:#DDF1E6;--ok-ink:#1E6B4C;--warn-bg:#FBE9C8;--warn-ink:#7A4E08;--bad-bg:#F9DCDA;--bad-ink:#8C2A26;
  --fd:Fredoka,system-ui,sans-serif;--fb:"Shantell Sans",system-ui,sans-serif;
  box-sizing:border-box;width:min(440px,calc(100vw - 32px));max-height:calc(100dvh - 32px);margin:auto;padding:0;
  border:1px solid var(--sand);border-radius:14px;background:#fff;color:var(--dg);font:400 16px/1.6 var(--fb);
  overflow:auto;text-align:left;letter-spacing:normal;text-transform:none}
.mah-auth::backdrop{background:rgba(23,48,42,.55)}
.mah-auth *,.mah-auth *::before,.mah-auth *::after{box-sizing:border-box}
.mah-auth__bar{display:flex;align-items:center;gap:8px;padding:12px 16px;background:var(--g);color:#fff}
.mah-auth__brand{display:flex;align-items:center;gap:8px;margin-right:auto;font:600 18px/1.2 var(--fd);color:var(--y)}
.mah-auth__brand img{width:auto;height:22px;display:block}
.mah-auth__x{appearance:none;border:0;background:transparent;color:#fff;font:600 24px/1 var(--fb);width:36px;height:36px;border-radius:999px;cursor:pointer}
.mah-auth__x:hover,.mah-auth__x:focus-visible{background:rgba(255,255,255,.14)}
.mah-auth__body{padding:20px 16px 24px}
@media (min-width:480px){.mah-auth__body{padding:24px 28px 28px}}
.mah-auth h2{margin:0 0 4px;font:600 24px/1.15 var(--fd);color:var(--dg)}
.mah-auth p{margin:0 0 12px}
.mah-auth a{color:var(--g);font-weight:600;text-decoration:underline}
.mah-auth__lead{color:var(--muted);font-size:14px}
.mah-auth__tabs{display:flex;gap:4px;margin:16px 0;padding:4px;border:1px solid var(--sand);border-radius:999px;background:var(--cr)}
.mah-auth__tab{flex:1;appearance:none;border:0;border-radius:999px;background:transparent;padding:8px 12px;font:600 14px/1.2 var(--fb);color:var(--muted);cursor:pointer}
.mah-auth__tab[aria-selected="true"]{background:#fff;color:var(--dg);box-shadow:inset 0 0 0 1px var(--sand)}
.mah-auth__btn{appearance:none;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:46px;margin:0;padding:10px 20px;
  border:2px solid var(--dg);border-radius:999px;background:transparent;color:var(--dg);font:600 16px/1.2 var(--fb);cursor:pointer;text-decoration:none}
.mah-auth__btn--main{background:var(--y);border-color:var(--y)}
.mah-auth__btn--google{border:1px solid var(--sand);background:#fff}
.mah-auth__btn:hover:not([aria-disabled="true"]):not(:disabled){filter:brightness(.96)}
.mah-auth__btn[aria-disabled="true"],.mah-auth__btn:disabled{opacity:.45;cursor:not-allowed}
.mah-auth__or{display:flex;align-items:center;gap:12px;margin:16px 0;color:var(--muted);font-size:14px}
.mah-auth__or::before,.mah-auth__or::after{content:"";flex:1;border-top:1px solid var(--sand)}
.mah-auth__field{display:block;margin:0 0 12px}
.mah-auth__field span{display:block;margin:0 0 4px;font:600 14px/1.2 var(--fb)}
.mah-auth__field input{display:block;width:100%;min-height:46px;margin:0;padding:10px 16px;border:1px solid var(--sand);border-radius:999px;
  background:var(--cr);color:var(--dg);font:400 16px/1.2 var(--fb)}
.mah-auth__field input:focus{outline:2px solid var(--g);outline-offset:1px}
.mah-auth__checks{margin:0 0 16px;padding:12px;border:1px solid var(--sand);border-radius:14px;background:var(--cr)}
.mah-auth__check{display:flex;gap:10px;align-items:flex-start;margin:0;padding:6px 0;font-size:14px;line-height:1.5;cursor:pointer}
.mah-auth__check input{flex:none;width:20px;height:20px;margin:1px 0 0;accent-color:var(--g);cursor:pointer}
.mah-auth__req{font:600 12px/1.4 var(--fb);color:var(--muted);margin:0 0 4px}
.mah-auth__hint{font-size:14px;color:var(--muted);margin:8px 0 0}
.mah-auth__link{appearance:none;border:0;background:none;padding:0;color:var(--g);font:600 14px/1.4 var(--fb);text-decoration:underline;cursor:pointer}
.mah-auth__row{display:flex;flex-direction:column;gap:8px;margin-top:12px}
.mah-auth__msg{margin:0 0 12px;padding:10px 14px;border-radius:14px;font-size:14px;background:var(--ok-bg);color:var(--ok-ink)}
.mah-auth__msg--error{background:var(--bad-bg);color:var(--bad-ink)}
.mah-auth__msg--warn{background:var(--warn-bg);color:var(--warn-ink)}
.mah-auth__msg:empty{display:none}
.mah-auth__busy{opacity:.6;pointer-events:none}
`;

function injectAssets(hubOrigin) {
  if (document.getElementById('mah-auth-css')) return;
  const style = document.createElement('style');
  style.id = 'mah-auth-css';
  style.textContent = CSS;
  document.head.append(style);
  // a hub saját tárhelyről szolgált betűi (GDPR: nem a Google Fonts); a hubon már be vannak töltve
  if (!document.querySelector('link[href$="fonts/fonts.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${hubOrigin}/fonts/fonts.css`;
    document.head.append(link);
  }
}

export function createAuthModal({
  app = 'hub', auth, fa, call, readUser, readLegal,
  hubOrigin = HUB_ORIGIN,
  // a megerősítő levél linkje ide hoz vissza; az alap a jelenlegi oldal (a query megmarad) + verified=1
  verifyUrl = () => {
    const q = new URLSearchParams(location.search);
    q.set('verified', '1');
    return `${location.origin}${location.pathname}?${q}`;
  },
  // a megerősítés után a regisztrációs ajándék és a függő hírlevél befejezése (a hub /account maga intézi)
  finishOnVerify = true,
  onSignedIn = null,
} = {}) {
  if (!auth || !fa || !call || !readUser) throw new Error('createAuthModal: auth, fa, call és readUser kell');
  const links = { privacy: `${hubOrigin}/privacy`, terms: `${hubOrigin}/terms` };
  if (hubOrigin === HUB_ORIGIN) { links.privacy = PRIVACY_URL; links.terms = TERMS_URL; }

  let dialog = null;
  let view = 'signin';         // signin | signup | consent | sent | declined
  let opts = {};               // open() beállításai
  let checks = { privacy: false, terms: false, newsletter: false };
  let kept = {};               // beírt név / e-mail újrarajzoláskor
  let msg = { text: '', kind: '' };
  let consentCtx = null;       // { user, isNew, update, resolve }
  let legalCache = null;
  let sentAfterGuard = false;  // e-mailes regisztráció után a „Check your inbox” nézet jön
  const okUids = new Set();    // ezen a lapon már rendben lévő fiókok
  const inflight = new Map();  // uid → folyamatban lévő guard

  const legal = async () => {
    if (legalCache) return legalCache;
    try { legalCache = (await readLegal?.()) ?? null; } catch { legalCache = null; }
    return legalCache;
  };

  function ensureDialog() {
    if (dialog) return dialog;
    injectAssets(hubOrigin);
    dialog = document.createElement('dialog');
    dialog.className = 'mah-auth';
    dialog.setAttribute('aria-labelledby', 'mah-auth-h');
    document.body.append(dialog);
    // Esc: csak a bezárható nézetekben
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); if (closable()) close(); });
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('change', onChange);
    dialog.addEventListener('submit', onSubmit);
    return dialog;
  }

  const closable = () => view !== 'consent' && opts.dismissible !== false;

  function show() {
    ensureDialog();
    render();
    if (!dialog.open) dialog.showModal();
  }

  function close() {
    if (!dialog?.open) return;
    dialog.close();
    const cb = opts.onClose;
    opts = {};
    cb?.();
  }

  const setMsg = (text = '', kind = '') => { msg = { text, kind }; };

  // ── Nézetek ────────────────────────────────────────────────────────────────────────────────────
  function render() {
    const body = view === 'consent' ? consentHtml()
      : view === 'sent' ? sentHtml()
        : view === 'declined' ? declinedHtml()
          : authHtml();
    dialog.innerHTML = `
      <div class="mah-auth__bar">
        <span class="mah-auth__brand"><img src="${esc(hubOrigin)}/brand/mark.svg" alt="" width="37" height="22">Mr. Andrew's Hub</span>
        ${closable() ? '<button class="mah-auth__x" type="button" data-x aria-label="Close">×</button>' : ''}
      </div>
      <div class="mah-auth__body">${body}</div>`;
    const focus = dialog.querySelector('[data-autofocus]');
    focus?.focus();
  }

  const msgHtml = () => `<p class="mah-auth__msg ${msg.kind ? `mah-auth__msg--${msg.kind}` : ''}" role="${msg.kind === 'error' ? 'alert' : 'status'}">${esc(msg.text)}</p>`;

  const checkHtml = (key, html, required) => `
    <label class="mah-auth__check"><input type="checkbox" data-check="${key}" ${checks[key] ? 'checked' : ''} ${required ? 'aria-required="true"' : ''}>
      <span>${html}</span></label>`;

  const requiredOk = () => checks.privacy && checks.terms;

  function checksHtml({ newsletter = true } = {}) {
    return `<div class="mah-auth__checks">
      <p class="mah-auth__req">Required</p>
      ${checkHtml('privacy', privacyConsentHtml({ href: links.privacy }), true)}
      ${checkHtml('terms', termsConsentHtml({ href: links.terms, privacyHref: links.privacy }), true)}
      ${newsletter ? `<p class="mah-auth__req" style="margin-top:8px">Optional</p>
      ${checkHtml('newsletter', newsletterConsentHtml({ href: links.privacy }), false)}` : ''}
    </div>`;
  }

  function authHtml() {
    const signup = view === 'signup';
    const off = signup && !requiredOk() ? 'aria-disabled="true"' : '';
    return `
      <h2 id="mah-auth-h">${signup ? 'Create your account' : 'Sign in'}</h2>
      <p class="mah-auth__lead">${esc(opts.lead || "One account for all of Mr. Andrew's apps. Your credits and your Hub pass work in each of them.")}</p>
      <div class="mah-auth__tabs" role="tablist" aria-label="Sign in or create an account">
        <button class="mah-auth__tab" type="button" role="tab" aria-selected="${!signup}" data-mode="signin">Sign in</button>
        <button class="mah-auth__tab" type="button" role="tab" aria-selected="${signup}" data-mode="signup">Create account</button>
      </div>
      ${msgHtml()}
      ${signup ? checksHtml() : ''}
      <button class="mah-auth__btn mah-auth__btn--google" type="button" data-google ${off}>${GOOGLE_G}Continue with Google</button>
      <p class="mah-auth__or">or with e-mail</p>
      <form data-form novalidate>
        ${signup ? `<label class="mah-auth__field"><span>Your name</span>
          <input type="text" name="name" autocomplete="name" maxlength="80" placeholder="Andrew Smith" value="${esc(kept.name)}"></label>` : ''}
        <label class="mah-auth__field"><span>E-mail</span>
          <input type="email" name="email" autocomplete="email" inputmode="email" required placeholder="you@school.com" value="${esc(kept.email)}"></label>
        <label class="mah-auth__field"><span>Password</span>
          <input type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8"
            placeholder="${signup ? 'At least 8 characters' : ''}"></label>
        <button class="mah-auth__btn mah-auth__btn--main" type="submit" ${off}>${signup ? 'Create account' : 'Sign in'}</button>
        ${signup
          ? (requiredOk() ? '' : '<p class="mah-auth__hint" data-hint>Tick the two required boxes to continue.</p>')
          : '<p class="mah-auth__hint"><button class="mah-auth__link" type="button" data-reset>Forgot your password?</button></p>'}
      </form>`;
  }

  function consentHtml() {
    const c = consentCtx;
    const intro = c?.update
      ? 'We have updated our Privacy Policy or our Terms and Conditions. Please read them and accept them to keep using your account.'
      : 'One more step: please accept these to use your account.';
    return `
      <h2 id="mah-auth-h">Before you continue</h2>
      <p class="mah-auth__lead">${esc(intro)}${c?.user?.email ? ` Signed in as <strong>${esc(c.user.email)}</strong>.` : ''}</p>
      ${msgHtml()}
      ${checksHtml({ newsletter: !c?.update })}
      <button class="mah-auth__btn mah-auth__btn--main" type="button" data-accept ${requiredOk() ? '' : 'aria-disabled="true"'}>Accept and continue</button>
      ${requiredOk() ? '' : '<p class="mah-auth__hint">Tick the two required boxes to continue.</p>'}
      <div class="mah-auth__row">
        ${c?.confirmDecline
          ? `<p class="mah-auth__msg mah-auth__msg--warn">${c.isNew
              ? 'Without your consent we cannot keep the account. We will delete the account you have just created.'
              : 'Your account and your work are kept, but you cannot use them until you accept. You will be signed out. You can delete your account in Settings.'}</p>
            <button class="mah-auth__btn" type="button" data-decline-yes>${c.isNew ? 'Delete the account' : 'Sign out'}</button>
            <button class="mah-auth__link" type="button" data-decline-no>Go back</button>`
          : '<button class="mah-auth__link" type="button" data-decline>I do not accept</button>'}
      </div>`;
  }

  function sentHtml() {
    return `
      <h2 id="mah-auth-h">Check your inbox</h2>
      ${msgHtml()}
      <p>We sent a link to <strong>${esc(kept.email)}</strong>. Open it to confirm your e-mail address and get your free credits.</p>
      <p class="mah-auth__lead">No e-mail? Check the spam folder.</p>
      <button class="mah-auth__btn mah-auth__btn--main" type="button" data-x data-autofocus>Continue</button>`;
  }

  function declinedHtml() {
    return `
      <h2 id="mah-auth-h">${consentCtx?.deleted ? 'Your account is deleted' : 'You are signed out'}</h2>
      <p>${consentCtx?.deleted
        ? 'We have deleted the account you created. Nothing was kept.'
        : 'You can sign in again any time and accept to keep using your account.'}</p>
      <button class="mah-auth__btn" type="button" data-x data-autofocus>Close</button>`;
  }

  // ── Események ──────────────────────────────────────────────────────────────────────────────────
  function keepFields() {
    const f = dialog.querySelector('[data-form]');
    if (f) kept = { name: f.name?.value ?? kept.name ?? '', email: f.email?.value ?? kept.email ?? '' };
  }

  function onChange(e) {
    const key = e.target?.dataset?.check;
    if (!key) return;
    checks[key] = e.target.checked;
    if (key !== 'newsletter') {
      // csak a gombok állapota változik – a fókusz a jelölőnégyzeten marad
      const ok = requiredOk();
      for (const b of dialog.querySelectorAll('[data-google],[data-form] [type=submit],[data-accept]')) {
        if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true');
      }
      const hint = dialog.querySelector('[data-hint]');
      if (hint) hint.hidden = ok;
    }
  }

  async function onClick(e) {
    const t = e.target.closest('button');
    if (!t || !dialog.contains(t)) return;
    if (t.matches('[data-x]')) return close();
    if (t.matches('[data-mode]')) { keepFields(); view = t.dataset.mode; setMsg(); return render(); }
    if (t.getAttribute('aria-disabled') === 'true') {
      setMsg('Tick the two required boxes first.', 'error');
      keepFields();
      return render();
    }
    if (t.matches('[data-google]')) return google();
    if (t.matches('[data-reset]')) return reset();
    if (t.matches('[data-accept]')) return accept();
    if (t.matches('[data-decline]')) { consentCtx.confirmDecline = true; setMsg(); return render(); }
    if (t.matches('[data-decline-no]')) { consentCtx.confirmDecline = false; return render(); }
    if (t.matches('[data-decline-yes]')) return decline();
    return undefined;
  }

  async function busy(fn) {
    dialog.classList.add('mah-auth__busy');
    try { return await fn(); } finally { dialog?.classList.remove('mah-auth__busy'); }
  }

  // Szinkron (a Google-ablak a kattintásban nyíljon, különben a böngésző tiltja): a verziók az open()-kor
  // betöltődtek; ha mégsem, az alap megy, és eltérésnél a szerver 'stale_version'-t ad → hozzájárulási lépés.
  function signupConsent() {
    const v = currentVersions(legalCache);
    return { privacy: v.privacy, terms: v.terms, newsletter: checks.newsletter };
  }

  async function google() {
    const signup = view === 'signup';
    keepFields();
    if (signup) savePending(signupConsent()); else clearPending();
    const provider = new fa.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await busy(() => fa.signInWithPopup(auth, provider));
      // a guard (onAuthStateChanged) viszi tovább
    } catch (err) {
      if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') {
        return fa.signInWithRedirect(auth, provider);
      }
      if (signup) clearPending();
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') return undefined;
      setMsg('Sign-in with Google did not work. Please try again.', 'error');
      render();
    }
    return undefined;
  }

  async function onSubmit(e) {
    e.preventDefault();
    const f = e.target.closest('[data-form]');
    if (!f) return;
    const signup = view === 'signup';
    keepFields();
    const email = f.email.value.trim();
    const password = f.password.value;
    if (signup && !requiredOk()) { setMsg('Tick the two required boxes first.', 'error'); return render(); }
    if (!isEmail(email)) { setMsg(AUTH_ERRORS['auth/invalid-email'], 'error'); return render(); }
    if (!password) { setMsg(AUTH_ERRORS['auth/missing-password'], 'error'); return render(); }
    if (signup && password.length < 8) { setMsg(AUTH_ERRORS['auth/weak-password'], 'error'); return render(); }
    try {
      await busy(async () => {
        if (!signup) { clearPending(); await fa.signInWithEmailAndPassword(auth, email, password); return; }
        savePending(signupConsent());
        sentAfterGuard = true; // a guard az onAuthStateChanged-ből előbb is lefuthat, mint a levél elmegy
        const cred = await fa.createUserWithEmailAndPassword(auth, email, password);
        const name = (f.name?.value ?? '').trim().slice(0, 80);
        if (name) await fa.updateProfile(cred.user, { displayName: name }).catch(() => {});
        await fa.sendEmailVerification(cred.user, { url: verifyUrl() }).catch(() => {});
      });
    } catch (err) {
      if (signup) { clearPending(); sentAfterGuard = false; }
      setMsg(authErrorText(err), 'error');
      render();
    }
    return undefined;
  }
  async function reset() {
    keepFields();
    const email = (kept.email ?? '').trim();
    if (!isEmail(email)) { setMsg('Type your e-mail above, then click "Forgot your password?" again.', 'error'); return render(); }
    try {
      await busy(() => fa.sendPasswordResetEmail(auth, email));
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') { setMsg(authErrorText(err), 'error'); return render(); }
    }
    // ugyanaz a válasz akkor is, ha nincs ilyen fiók (ne áruljuk el, ki regisztrált)
    setMsg(`If there is an account for ${email}, we have sent a link to reset the password.`);
    return render();
  }

  async function sendAccept(user, p) {
    // a regisztráció forrása (utm_*, src, oldal) – a szerver csak friss fióknál, egyszer menti (signupSource)
    const source = { search: location.search.slice(0, 600), page: location.pathname.slice(0, 120) };
    await call('acceptConsent', { privacy: p.privacy, terms: p.terms, app, source });
    if (p.newsletter) {
      call('setNewsletter', { subscribed: true, source: 'signup' }).catch((err) => console.warn('setNewsletter', err?.message));
    }
    okUids.add(user.uid);
  }

  async function accept() {
    const c = consentCtx;
    if (!c || !requiredOk()) return;
    try {
      legalCache = null; // friss verzió: ha közben új jött ki, azt fogadja el
      await legal();
      await busy(() => sendAccept(c.user, signupConsent()));
    } catch (err) {
      console.warn('acceptConsent', err?.message);
      setMsg('We could not save your answer. Please try again.', 'error');
      return render();
    }
    consentCtx = null;
    finish(c.user, c.resolve);
    return undefined;
  }

  async function decline() {
    const c = consentCtx;
    if (!c) return;
    let deleted = false;
    try {
      if (c.isNew) deleted = (await busy(() => call('declineConsent', {})))?.deleted === true;
    } catch (err) {
      console.warn('declineConsent', err?.message);
    }
    await fa.signOut(auth).catch(() => {});
    consentCtx = { deleted };
    view = 'declined';
    render();
    c.resolve(false);
  }

  function finish(user, resolve) {
    const showSent = sentAfterGuard;
    sentAfterGuard = false;
    checks = { privacy: false, terms: false, newsletter: false };
    setMsg();
    if (showSent) { view = 'sent'; show(); } else if (dialog?.open) close();
    resolve?.(true);
    onSignedIn?.(user);
    if (finishOnVerify) finishVerify(user);
  }

  // A megerősítő levél linkje (?verified=1): ajándék és a függő hírlevél-feliratkozás befejezése.
  async function finishVerify(user) {
    const q = new URLSearchParams(location.search);
    if (!q.get('verified')) return;
    q.delete('verified');
    try { history.replaceState(history.state, '', `${location.pathname}${q.toString() ? `?${q}` : ''}${location.hash}`); } catch { /* régi böngésző */ }
    try {
      await (fa.reload ? fa.reload(user) : user.reload?.());
      if (!auth.currentUser?.emailVerified) return;
      await auth.currentUser.getIdToken(true).catch(() => {});
      await call('claimSignupBonus', {}).catch((err) => console.warn('claimSignupBonus', err?.message));
      const doc = await readUser(user.uid).catch(() => null);
      if (doc?.newsletter?.pending === true) await call('setNewsletter', { subscribed: true }).catch(() => {});
    } catch (err) { console.warn('verify', err?.message); }
  }

  // ── Kapu ──────────────────────────────────────────────────────────────────────────────────────
  // true: a fiók használható (vagy nem tanári fiók: anonim diák, e-mail nélküli custom token); false: nincs
  // belépve, vagy elutasította. Ugyanarra a fiókra párhuzamos hívás ugyanazt az ígéretet kapja.
  function guard(user) {
    if (!user) {
      if (consentCtx?.resolve) { const r = consentCtx.resolve; consentCtx = null; if (view === 'consent') close(); r(false); }
      return Promise.resolve(false);
    }
    if (user.isAnonymous || !user.email) return Promise.resolve(true);
    if (okUids.has(user.uid)) {
      if (dialog?.open && (view === 'signin' || view === 'signup')) finish(user, null);
      return Promise.resolve(true);
    }
    if (!inflight.has(user.uid)) {
      const p = check(user).finally(() => inflight.delete(user.uid));
      inflight.set(user.uid, p);
    }
    return inflight.get(user.uid);
  }

  async function check(user) {
    const [doc, lg] = await Promise.all([readUser(user.uid).catch(() => null), legal()]);
    if (!consentMissing(doc?.consent, lg).length) {
      okUids.add(user.uid);
      finish(user, null);
      return true;
    }
    // a Create account fülön már megadott hozzájárulás (Google-ablak, átirányítás vagy e-mailes regisztráció után)
    const pending = takePending();
    if (pending && !everAccepted(doc?.consent)) {
      const want = currentVersions(lg);
      if (pending.privacy === want.privacy && pending.terms === want.terms) {
        try {
          await sendAccept(user, pending);
          finish(user, null);
          return true;
        } catch (err) { console.warn('acceptConsent', err?.message); }
      }
    }
    return new Promise((resolve) => {
      const created = Date.parse(user.metadata?.creationTime ?? '');
      consentCtx = {
        user,
        isNew: !everAccepted(doc?.consent) && Number.isFinite(created) && Date.now() - created < 24 * 60 * 60 * 1000,
        update: everAccepted(doc?.consent),
        resolve,
      };
      checks = { privacy: false, terms: false, newsletter: false };
      view = 'consent';
      setMsg();
      show();
    });
  }

  // ── Nyilvános felület ─────────────────────────────────────────────────────────────────────────
  function open({ mode = 'signin', message = '', lead = '', dismissible = true, onClose = null, email = '' } = {}) {
    if (view === 'consent' && dialog?.open) return; // a hozzájárulási lépés nem cserélhető le
    opts = { lead, dismissible, onClose };
    view = mode === 'signup' ? 'signup' : 'signin';
    if (email) kept = { ...kept, email };
    setMsg(message, message ? 'warn' : '');
    show();
    legal(); // a verziók előre: a Google-ablak a kattintásban nyíljon
  }

  return { open, close, guard, get isOpen() { return !!dialog?.open; } };
}

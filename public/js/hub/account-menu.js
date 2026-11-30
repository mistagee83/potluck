// COPY of D:/dev/Edtechhub/shared/account-menu.js (Mr. Andrew's EdTech Hub). Do not edit here: change the Hub's file,
// then run `npm run sync:hub` in this repo.
// Közös fiókmenü az appok fejlécében (2026-11-30, tulajdonosi szabály): minden app jobb felső sarkában az avatár,
// rákattintva a felhasználói menü; a kilépés minden appban az app landingjére visz vissza.
// Forrás: a hub repója (shared/account-menu.js); az appokba másolat kerül a shared/avatar.js mellé (WR
// scripts/hub-masolat.mjs, QotD scripts/hub-copy.mjs, a többi scripts/sync-hub.mjs) – változtatni CSAK itt.
// Spec: „Egy fiók, közös belépés” → „Fiókmenü az appokban”.
//
// Firebase-importot nem tartalmaz: a hívó adja be a kilépést.
//
//   const menu = mountAccountMenu(slot, { user, avatar, signOut: () => signOut(auth), landingUrl: '/' });
//   menu.setAvatar(id)   // a users/{uid}.avatar változásakor
//   menu.destroy()       // kijelentkezett nézetnél
//
// Menü: a név és az e-mail, az app saját pontjai (items), „Your account” és „Settings” (a hubon), „Sign out”.

import { avatarSrc, initialOf, HUB_ORIGIN } from './avatar.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// A hub design systemje a menüre szűkítve (shared/tokens.css értékei), hogy az app stílusa ne írja felül.
const CSS = `
.mah-menu{--dg:#17302A;--cr:#FBF6EA;--sand:#E8DFC8;--muted:#4E5F59;--g:#23423A;--bad:#8C2A26;
  position:relative;display:inline-flex;flex:none;margin-left:auto;font:400 16px/1.4 "Shantell Sans",system-ui,sans-serif;text-align:left}
.mah-menu *,.mah-menu *::before,.mah-menu *::after{box-sizing:border-box}
.mah-menu__btn{appearance:none;display:inline-grid;place-items:center;width:44px;height:44px;margin:0;padding:3px;border:0;border-radius:999px;
  background:transparent;cursor:pointer}
.mah-menu__btn:focus-visible{outline:2px solid var(--cr);outline-offset:2px}
.mah-menu__face{display:grid;place-items:center;width:38px;height:38px;border-radius:999px;border:2px solid var(--sand);overflow:hidden;
  background:var(--cr);color:var(--g);font:600 17px/1 Fredoka,system-ui,sans-serif}
.mah-menu__btn:hover .mah-menu__face,.mah-menu__btn[aria-expanded="true"] .mah-menu__face{border-color:var(--g);box-shadow:0 0 0 2px var(--cr)}
.mah-menu__face img{display:block;width:100%;height:100%}
.mah-menu__panel{position:absolute;right:0;top:calc(100% + 6px);z-index:1000;display:grid;width:max-content;min-width:230px;max-width:min(300px,calc(100vw - 32px));
  margin:0;padding:8px;background:#fff;border:1px solid var(--sand);border-radius:14px;color:var(--dg)}
.mah-menu__panel[hidden]{display:none}
.mah-menu__who{display:grid;gap:2px;margin:0 0 6px;padding:8px 10px 10px;border-bottom:1px solid var(--sand);font-size:14px;overflow-wrap:anywhere}
.mah-menu__who strong{font-weight:600;color:var(--dg)}
.mah-menu__who span{color:var(--muted)}
.mah-menu__item{appearance:none;display:block;width:100%;margin:0;padding:10px;border:0;border-radius:8px;background:none;color:var(--dg);
  font:600 14px/1.2 "Shantell Sans",system-ui,sans-serif;text-align:left;text-decoration:none;cursor:pointer}
.mah-menu__item:hover,.mah-menu__item:focus-visible{background:var(--cr);outline:none}
.mah-menu__sep{height:1px;margin:6px 0;background:var(--sand);border:0}
`;

function injectAssets(hubOrigin) {
  if (document.getElementById('mah-menu-css')) return;
  const style = document.createElement('style');
  style.id = 'mah-menu-css';
  style.textContent = CSS;
  document.head.append(style);
  if (!document.querySelector('link[href$="fonts/fonts.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${hubOrigin}/fonts/fonts.css`;
    document.head.append(link);
  }
}

let seq = 0;

export function mountAccountMenu(slot, {
  user, avatar = null, signOut,
  landingUrl = '/',
  hubOrigin = HUB_ORIGIN,
  items = [],                // az app saját pontjai: { label, href } vagy { label, onClick }
  beforeSignOut = null,      // pl. mentetlen munka: () => boolean | Promise<boolean>; false = marad
} = {}) {
  if (!slot || typeof signOut !== 'function') throw new Error('mountAccountMenu: slot és signOut kell');
  injectAssets(hubOrigin);
  const id = `mah-menu-${++seq}`;
  let current = user ?? {};
  let avatarId = avatar;

  const root = document.createElement('div');
  root.className = 'mah-menu';
  slot.replaceChildren(root);

  const faceHtml = () => {
    const src = avatarSrc(avatarId, hubOrigin);
    return src ? `<img src="${esc(src)}" alt="" width="38" height="38">` : esc(initialOf(current.displayName, current.email));
  };

  function render() {
    root.innerHTML = `
      <button class="mah-menu__btn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="${id}" aria-label="Your account menu">
        <span class="mah-menu__face" aria-hidden="true">${faceHtml()}</span>
      </button>
      <div class="mah-menu__panel" id="${id}" hidden>
        <p class="mah-menu__who">${current.displayName ? `<strong>${esc(current.displayName)}</strong>` : ''}<span>${esc(current.email ?? '')}</span></p>
        ${items.map((it, i) => (it.href
          ? `<a class="mah-menu__item" href="${esc(it.href)}" data-item="${i}">${esc(it.label)}</a>`
          : `<button class="mah-menu__item" type="button" data-item="${i}">${esc(it.label)}</button>`)).join('')}
        ${items.length ? '<hr class="mah-menu__sep">' : ''}
        <a class="mah-menu__item" href="${esc(hubOrigin)}/account" target="_blank" rel="noopener">Your account</a>
        <a class="mah-menu__item" href="${esc(hubOrigin)}/account#settings" target="_blank" rel="noopener">Settings</a>
        <hr class="mah-menu__sep">
        <button class="mah-menu__item" type="button" data-signout>Sign out</button>
      </div>`;
  }
  render();

  const btn = () => root.querySelector('.mah-menu__btn');
  const panel = () => root.querySelector('.mah-menu__panel');
  const isOpen = () => !panel().hidden;
  function setOpen(open, focusBtn = false) {
    panel().hidden = !open;
    btn().setAttribute('aria-expanded', String(open));
    if (open) panel().querySelector('.mah-menu__item')?.focus();
    else if (focusBtn) btn().focus();
  }

  async function doSignOut() {
    setOpen(false);
    if (beforeSignOut && !(await beforeSignOut())) return;
    try { await signOut(); } finally { location.assign(landingUrl); }
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.classList.contains('mah-menu__btn')) { setOpen(!isOpen()); return; }
    if (t.matches('[data-signout]')) { doSignOut(); return; }
    const it = items[Number(t.dataset.item)];
    if (it?.onClick) { e.preventDefault(); setOpen(false); it.onClick(); return; }
    setOpen(false);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); setOpen(false, true); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && isOpen()) {
      const list = [...panel().querySelectorAll('.mah-menu__item')];
      const i = list.indexOf(document.activeElement);
      list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
      e.preventDefault();
    }
  });
  const outside = (e) => { if (isOpen() && !root.contains(e.target)) setOpen(false); };
  document.addEventListener('click', outside);

  return {
    setAvatar(next) { avatarId = next ?? null; const f = root.querySelector('.mah-menu__face'); if (f) f.innerHTML = faceHtml(); },
    setUser(next) { current = next ?? {}; const open = isOpen(); render(); if (open) setOpen(true); },
    destroy() { document.removeEventListener('click', outside); root.remove(); },
  };
}

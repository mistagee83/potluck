// COPY of D:/dev/Edtechhub/shared/consent-texts.js (Mr. Andrew's EdTech Hub). Do not edit here: change the Hub's file,
// then run `npm run sync:hub` in this repo.
// Hozzájárulási szövegek és a hozzájárulás állapota egy helyen (jogász, 2026-11-30; a magyar javaslat angol fordítása).
// A jelölőnégyzetek alapból nincsenek bejelölve, és mindegyik mellett ott az adatkezelési tájékoztató linkje.
// Tiszta modul (függőség nélkül): a hub oldalai, a közös belépő-modál (shared/auth-modal.js, az appokba is
// másolva) és a functions (functions/shared/) is innen veszi.

export const PRIVACY_URL = 'https://mrandrewshub.com/privacy';
export const TERMS_URL = 'https://mrandrewshub.com/terms';

const privacyLink = (href) => `<a href="${href}" target="_blank" rel="noopener">Privacy Policy</a>`;

// Hírlevél (regisztráció, fiókbeállítások, ingyenes anyag). withName: ahol nevet is kérünk (fiók);
// a kijelentkezett letöltőűrlap csak e-mail-címet kér.
export function newsletterConsentHtml({ withName = true, href = '/privacy' } = {}) {
  const data = withName ? 'my name and e-mail address' : 'my e-mail address';
  return `I'd like to get the Mr. Andrew's Hub newsletter with news, teaching resources and offers, `
    + `and I agree that Mr. Andrew's Hub uses ${data} for it. I can unsubscribe at any time. ${privacyLink(href)}`;
}

// Regisztráció (2026-11-30): két külön, kötelező pipa – adatkezelés és Felhasználási feltételek.
export function privacyConsentHtml({ href = '/privacy' } = {}) {
  return `I have read the Privacy Policy and I agree that Mr. Andrew's Hub processes the personal data needed for `
    + `registration and for managing my account as described in it. ${privacyLink(href)}`;
}
export function termsConsentHtml({ href = '/terms', privacyHref = '/privacy' } = {}) {
  return `I accept the <a href="${href}" target="_blank" rel="noopener">Terms and Conditions</a>. ${privacyLink(privacyHref)}`;
}

// ── Verziók ──────────────────────────────────────────────────────────────────────────────────────────
// A jelenlegi verzió a settings/legal dokumentumban él (privacyVersion, termsVersion; Admin → Site).
// Ha a dokumentum hiányzik, ez az alap. Verzió = dátum (ÉÉÉÉ-HH-NN), egy napon belüli második kiadásnál
// betűjellel (2026-11-30b). Új verzió → minden fiók a következő belépéskor újra elfogad.
export const LEGAL_DEFAULTS = Object.freeze({ privacyVersion: '2026-11-30', termsVersion: '2026-11-30' });
export const CONSENT_KINDS = Object.freeze(['privacy', 'terms']);
const VERSION_RE = /^\d{4}-\d{2}-\d{2}[a-z]?$/;
export const isLegalVersion = (v) => typeof v === 'string' && VERSION_RE.test(v);

// settings/legal (vagy null) → { privacy, terms } a jelenlegi verziókkal; hibás mező helyett az alap.
export function currentVersions(legal) {
  const pick = (k) => (isLegalVersion(legal?.[`${k}Version`]) ? legal[`${k}Version`] : LEGAL_DEFAULTS[`${k}Version`]);
  return { privacy: pick('privacy'), terms: pick('terms') };
}

// users/{uid}.consent → a még el nem fogadott fajták (üres tömb = minden rendben).
// consent = { privacy: { version, at }, terms: { version, at }, app }
export function consentMissing(consent, legal) {
  const want = currentVersions(legal);
  return CONSENT_KINDS.filter((k) => consent?.[k]?.version !== want[k]);
}

// Volt-e már valaha elfogadás (verziótól függetlenül): ez dönti el, hogy elutasításkor a fiók törlődik
// (új fiók) vagy csak kijelentkezik (meglévő fiók, új verzió).
export const everAccepted = (consent) => CONSENT_KINDS.some((k) => isLegalVersion(consent?.[k]?.version));

// Az app, ahonnan az elfogadás jött (a naplóba). Ismeretlen → 'hub'.
export const CONSENT_APPS = Object.freeze(['hub', 'writing-review', 'qotd', 'hubbaloo', 'potluck', 'wordnerd', 'worksheep', 'xplanatorium']);
export const cleanConsentApp = (a) => (CONSENT_APPS.includes(a) ? a : 'hub');

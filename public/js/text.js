// Teacher UI text (English). Sentence case, no exclamation marks, no emoji (Hub voice).
export const TT = {
  appName: 'Potluck',
  tagline: 'Group projects where everyone brings something.',
  signin: {
    title: 'Sign in',
    lead: 'Sign in to plan and run your Potluck projects.',
    signIn: 'Sign in',
    create: 'Create account',
    home: 'About Potluck',
  },
  testTeacher: 'Emulator: sign in as the test teacher',
  signOut: 'Sign out',
  loading: 'Loading',
  templatesTitle: 'Templates',
  lessons: '{n} lessons',
  weeks: '{n} weeks',
  ages: 'ages {min}-{max}',
  phases: '{n} phases',
  groupSize: 'groups of {min}-{max}',
};

export const t = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

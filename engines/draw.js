// Team draw (pure, no dependencies): the stand-alone draw a teacher runs in class. Students join with a
// code (or the QR code) and a nickname; the teacher draws balanced random teams, looks at them, draws
// again or saves. A saved draw can be put into a project (its teams become the project's groups).
// Shared by the browser and the Cloud Functions; the caller supplies the randomness.

export const DRAW_STATUS = Object.freeze({ open: 'open', drawn: 'drawn', saved: 'saved' });
export const DRAW_MODES = Object.freeze(['count', 'size']);
export const DRAW_LIMITS = Object.freeze({
  entrants: 60, // as many as a project takes
  teams: [2, 12], // a project has at most 12 groups
  size: [2, 15],
  teamName: 40,
  title: 60,
  hours: 24, // a draw is deleted a day after it was made
  perTeacher: 10, // open draws at a time
});

export const defaultTeamNames = (n) => Array.from({ length: n }, (_, i) => `Team ${i + 1}`);

/**
 * How many teams a draw makes for `n` students: mode 'count' asks for that many teams (never more teams than
 * students), mode 'size' for teams of about that size (balanced: sizes differ by at most one).
 */
export function teamCount(n, mode, value) {
  const [min, max] = DRAW_LIMITS.teams;
  if (n <= 0) return 0;
  const v = Math.trunc(Number(value));
  const want = mode === 'size' ? Math.max(1, Math.round(n / Math.max(1, v))) : v;
  return Math.max(Math.min(min, n), Math.min(max, want, n));
}

/** Checks the teacher's settings. Returns an error reason or null. */
export function settingsError({ mode, value }) {
  if (!DRAW_MODES.includes(mode)) return 'bad-mode';
  const v = Number(value);
  const [min, max] = mode === 'size' ? DRAW_LIMITS.size : DRAW_LIMITS.teams;
  if (!Number.isInteger(v) || v < min || v > max) return 'bad-draw-size';
  return null;
}

/** Fisher-Yates shuffle (a copy); rand(n) → 0..n-1. */
export function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Random balanced teams: ids are shuffled and dealt out one by one; which teams get the one extra member
 * is random too. Returns an array of `count` arrays of ids.
 */
export function drawTeams(ids, count, rand) {
  if (count <= 0) return [];
  const order = shuffle([...Array(count).keys()], rand);
  const teams = Array.from({ length: count }, () => []);
  shuffle(ids, rand).forEach((id, i) => teams[order[i % count]].push(id));
  return teams;
}

/** Team names for `count` teams: the teacher's names in order, "Team n" for the rest. */
export function teamNames(names, count) {
  const given = Array.isArray(names) ? names : [];
  return defaultTeamNames(count).map((d, i) => (typeof given[i] === 'string' && given[i].trim() ? given[i].trim() : d));
}

/** Moves one id to another team (the teacher's correction after a draw). Returns new teams. */
export function moveMember(teams, id, to) {
  if (!Number.isInteger(to) || to < 0 || to >= teams.length) return teams;
  return teams.map((members, i) => {
    const rest = members.filter((x) => x !== id);
    return i === to ? [...rest, id] : rest;
  });
}

/**
 * Where a saved draw goes in a project. Setup: the teams become the group names (g1..gn). Running: team i
 * fills the project's i-th group; teams beyond the groups become new groups. Returns
 * { groupNames?: string[], newGroups: [{ id, name, order }], targets: groupId[] } (targets[i] for team i).
 */
export function projectPlan({ status, teams, groups = [], nextGroup = null }) {
  if (status === 'setup') {
    return { groupNames: teams.map((t) => t.name), newGroups: [], targets: teams.map((_, i) => `g${i + 1}`) };
  }
  const sorted = groups.slice().sort((a, b) => a.order - b.order);
  let n = nextGroup ?? sorted.length + 1;
  let order = sorted.reduce((m, g) => Math.max(m, g.order + 1), 0);
  const newGroups = [];
  const targets = teams.map((t, i) => {
    if (sorted[i]) return sorted[i].id;
    const g = { id: `g${n}`, name: t.name, order };
    n += 1; order += 1;
    newGroups.push(g);
    return g.id;
  });
  return { newGroups, targets, nextGroup: n };
}

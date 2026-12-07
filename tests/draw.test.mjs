import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import * as D from '../engines/draw.js';
import * as Q from '../engines/qr.js';

test('team count: by count or by size, never more teams than students', () => {
  assert.equal(D.teamCount(24, 'count', 4), 4);
  assert.equal(D.teamCount(3, 'count', 6), 3);
  assert.equal(D.teamCount(24, 'size', 4), 6);
  assert.equal(D.teamCount(25, 'size', 4), 6);
  assert.equal(D.teamCount(27, 'size', 4), 7);
  assert.equal(D.teamCount(5, 'size', 4), 2);
  assert.equal(D.teamCount(1, 'count', 4), 1);
  assert.equal(D.teamCount(0, 'count', 4), 0);
  assert.equal(D.teamCount(200, 'size', 2), 12);
});

test('settings are checked', () => {
  assert.equal(D.settingsError({ mode: 'count', value: 4 }), null);
  assert.equal(D.settingsError({ mode: 'size', value: 3 }), null);
  assert.equal(D.settingsError({ mode: 'count', value: 1 }), 'bad-draw-size');
  assert.equal(D.settingsError({ mode: 'count', value: 13 }), 'bad-draw-size');
  assert.equal(D.settingsError({ mode: 'size', value: 2.5 }), 'bad-draw-size');
  assert.equal(D.settingsError({ mode: 'other', value: 3 }), 'bad-mode');
});

test('draw: everyone once, sizes differ by at most one, random', () => {
  const ids = Array.from({ length: 23 }, (_, i) => `s${i}`);
  const seen = new Set();
  for (let run = 0; run < 50; run += 1) {
    const teams = D.drawTeams(ids, 5, randomInt);
    assert.equal(teams.length, 5);
    assert.deepEqual(teams.flat().sort(), ids.slice().sort());
    const sizes = teams.map((t) => t.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    seen.add(JSON.stringify(teams));
  }
  assert.ok(seen.size > 40, 'draws differ');
});

test('team names and moving a member', () => {
  assert.deepEqual(D.teamNames(['Red', '', '  Blue '], 4), ['Red', 'Team 2', 'Blue', 'Team 4']);
  const moved = D.moveMember([['a', 'b'], ['c']], 'a', 1);
  assert.deepEqual(moved, [['b'], ['c', 'a']]);
  assert.deepEqual(D.moveMember([['a']], 'a', 5), [['a']]);
});

test('project plan: setup renames the groups, running fills groups and adds the rest', () => {
  const teams = [{ name: 'Red' }, { name: 'Blue' }, { name: 'Green' }];
  assert.deepEqual(D.projectPlan({ status: 'setup', teams }), { groupNames: ['Red', 'Blue', 'Green'], newGroups: [], targets: ['g1', 'g2', 'g3'] });
  const run = D.projectPlan({ status: 'running', teams, groups: [{ id: 'g2', order: 1 }, { id: 'g1', order: 0 }], nextGroup: 3 });
  assert.deepEqual(run.targets, ['g1', 'g2', 'g3']);
  assert.deepEqual(run.newGroups, [{ id: 'g3', name: 'Green', order: 2 }]);
  assert.equal(run.nextGroup, 4);
});

// ---- QR -------------------------------------------------------------------------------------------------
test('QR Reed-Solomon: the HELLO WORLD 1-M example', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(Q.rsRemainder(data, Q.rsDivisor(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('QR format and version bits match the standard tables', () => {
  assert.equal(Q.formatBits('L', 0).toString(2).padStart(15, '0'), '111011111000100');
  assert.equal(Q.formatBits('M', 0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(Q.formatBits('Q', 0).toString(2).padStart(15, '0'), '011010101011111');
  assert.equal(Q.formatBits('H', 7).toString(2).padStart(15, '0'), '000100000111011');
  assert.equal(Q.versionBits(7).toString(2).padStart(18, '0'), '000111110010010100');
});

test('QR capacities match the standard (byte mode)', () => {
  // data codewords per version for level M: 16, 28, 44, 64, 86, 108, 124, 154, 182, 216
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => Q.dataCodewords(v, 1)), [16, 28, 44, 64, 86, 108, 124, 154, 182, 216]);
});

test('QR: a draw link fits, size, finder patterns, quiet zone in SVG', () => {
  const qr = Q.encodeQr('https://potluck.mrandrewshub.com/draw.html?code=ABC234');
  assert.equal(qr.version, 4);
  assert.equal(qr.size, 33);
  const m = qr.modules;
  // finder: dark ring, light ring, dark 3x3 core
  for (const [x, y] of [[0, 0], [qr.size - 7, 0], [0, qr.size - 7]]) {
    assert.ok(m[y][x] && m[y + 6][x + 6] && !m[y + 1][x + 1] && m[y + 3][x + 3]);
  }
  assert.ok(m[qr.size - 8][8], 'the always-dark module');
  const svg = Q.qrSvg(qr);
  assert.match(svg, /viewBox="0 0 41 41"/);
  assert.throws(() => Q.encodeQr('x'.repeat(400)), /too-long/);
  assert.equal(Q.encodeQr('x'.repeat(200)).version, 10);
});

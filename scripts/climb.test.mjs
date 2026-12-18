import test from 'node:test';
import assert from 'node:assert/strict';
import { nextTier, lpLeft, climbOf, scoreClimb } from './climb.mjs';

const rank = (tier, div, lp) => {
  const T = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
  const i = T.indexOf(tier);
  return { tier, rank: div, lp, score: i >= 0 ? i * 400 + { IV: 0, III: 100, II: 200, I: 300 }[div] + lp : 2800 + lp };
};
const win = { startMs: Date.parse('2026-12-05T00:00:00+01:00'), endMs: Date.parse('2027-01-11T00:00:00+01:00') };
const now = win.startMs + 20 * 3600_000;

test('the goal is the next tier', () => {
  assert.equal(nextTier('EMERALD'), 'DIAMOND');
  assert.equal(nextTier('DIAMOND'), 'MASTER');
  assert.equal(nextTier('MASTER'), 'GRANDMASTER');
  assert.equal(nextTier('CHALLENGER'), 'CHALLENGER');
});

test('LP left below Master: 100 per division', () => {
  assert.equal(lpLeft(rank('EMERALD', 'III', 23), 'DIAMOND'), 277);
  assert.equal(lpLeft(rank('DIAMOND', 'II', 1), 'MASTER'), 199);
  assert.equal(lpLeft(rank('DIAMOND', 'I', 99), 'MASTER'), 1);
  assert.equal(lpLeft(rank('MASTER', 'I', 0), 'MASTER'), 0);
});

test('LP left to Grandmaster uses the ladder cutoff, at least 200', () => {
  assert.equal(lpLeft(rank('MASTER', 'I', 78), 'GRANDMASTER', { GRANDMASTER: 610 }), 532);
  assert.equal(lpLeft(rank('MASTER', 'I', 78), 'GRANDMASTER', {}), 122);
  assert.equal(lpLeft(rank('MASTER', 'I', 700), 'GRANDMASTER', { GRANDMASTER: 610 }), 0); // above it, promoted at Riot's daily update
  assert.equal(lpLeft(rank('GRANDMASTER', 'I', 300), 'GRANDMASTER', { GRANDMASTER: 610 }), 0);
});

test('the goal comes from the rank on the first update of the climb', () => {
  const c = climbOf(null, { key: 'k', rank: rank('MASTER', 'I', 78), win, now, cutoffs: { GRANDMASTER: 610 } });
  assert.deepEqual([c.from, c.target, c.left, c.baseLeft], ['MASTER', 'GRANDMASTER', 532, 532]);
});

test('reaching the goal counts once and stays', () => {
  const base = { key: 'k', win, cutoffs: {} };
  let c = climbOf(null, { ...base, rank: rank('EMERALD', 'I', 80), now });
  assert.deepEqual([c.from, c.target, c.left, c.baseLeft, c.reachedAt], ['EMERALD', 'DIAMOND', 20, 20, null]);
  c = climbOf(c, { ...base, rank: rank('DIAMOND', 'IV', 15), now: now + 1000 });
  assert.equal(c.reachedAt, now + 1000);
  assert.equal(c.target, 'DIAMOND'); // the goal doesn't move up after a promotion
  c = climbOf(c, { ...base, rank: rank('EMERALD', 'I', 60), now: now + 2000 });
  assert.equal(c.reachedAt, now + 1000);
  assert.equal(c.left, 40);
});

test('no new goals reached after the end', () => {
  const base = { key: 'k', win, cutoffs: {} };
  let c = climbOf(null, { ...base, rank: rank('EMERALD', 'I', 80), now });
  c = climbOf(c, { ...base, rank: rank('DIAMOND', 'IV', 0), now: win.endMs + 1 });
  assert.equal(c.reachedAt, null);
});

test('a new window starts a new climb; unranked players get a goal once ranked', () => {
  const base = { win, cutoffs: {}, now };
  const old = { key: 'old', from: 'GOLD', target: 'PLATINUM', baseLeft: 50, left: 0, reachedAt: 1 };
  assert.equal(climbOf(old, { ...base, key: 'new', rank: rank('EMERALD', 'II', 0) }).target, 'DIAMOND');
  const none = climbOf(null, { ...base, key: 'new', rank: null });
  assert.equal(none.target, null);
  assert.equal(climbOf(none, { ...base, key: 'new', rank: rank('SILVER', 'I', 0) }).target, 'GOLD');
});

test('moving the end date keeps the climb (old keys were "start|end")', () => {
  const base = { win, cutoffs: {}, now };
  const old = { key: '100|200', from: 'GOLD', target: 'PLATINUM', baseLeft: 50, left: 0, reachedAt: 1 };
  const c = climbOf(old, { ...base, key: '100', rank: rank('EMERALD', 'II', 0) });
  assert.deepEqual([c.key, c.target, c.reachedAt], ['100', 'PLATINUM', 1]);
  assert.equal(climbOf(old, { ...base, key: '101', rank: rank('EMERALD', 'II', 0) }).target, 'DIAMOND');
});

test('board: highest rank on top, unranked last, W-L from the challenge games', () => {
  const mk = (name, r, games = 0, wins = 0) => ({ name, ranks: { solo: r, flex: null }, history: [], modes: { solo: { stats: { games, wins } } } });
  const players = [mk('A', rank('EMERALD', 'III', 23), 11, 10), mk('B', rank('DIAMOND', 'II', 1)), mk('C', null), mk('D', rank('PLATINUM', 'I', 95))];
  const sum = scoreClimb(players, {}, win, now);
  assert.deepEqual(players.map((p) => p.climb.solo.place), [2, 1, 4, 3]);
  assert.deepEqual([players[0].climb.solo.wins, players[0].climb.solo.losses], [10, 1]);
  assert.deepEqual(sum.queues.solo, { done: 0, total: 3 });
});

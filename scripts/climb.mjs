// End-of-season climb: every account has to reach the next tier by challenge.end
// (Emerald → Diamond, Diamond → Master, Master → Grandmaster, …). Pure functions only;
// scripts/update.mjs stores the result on each player (p.climb[queue]) and the page and
// the Discord post only show it. Tests: scripts/climb.test.mjs.

export const LADDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const MASTER = 7; // index of MASTER: from here on there are no divisions, only open-ended LP
// Grandmaster and Challenger need at least this much LP (EUW); the real cutoff is usually
// higher and comes from the current ladder (lowest LP in that league, see update.mjs).
export const APEX_MIN = { GRANDMASTER: 200, CHALLENGER: 500 };
export const CLIMB_QUEUES = ['solo', 'flex'];

export const tierIndex = (t) => LADDER.indexOf(t);
export const nextTier = (t) => LADDER[Math.min(tierIndex(t) + 1, LADDER.length - 1)];

// LP the GM / Challenger cutoff currently sits at.
export const cutoffOf = (target, cutoffs = {}) => Math.max(cutoffs[target] ?? 0, APEX_MIN[target] ?? 0);

// LP still missing from rank r ({ tier, lp, score }, score as in update.mjs) to `target`.
// Below Master every division is 100 LP, so Emerald 3 23 LP → Diamond is 277 LP.
// Grandmaster and Challenger are reached by passing the cutoff (Riot promotes once a day).
export function lpLeft(r, target, cutoffs = {}) {
  if (!r || !target) return null;
  const ti = tierIndex(target);
  if (tierIndex(r.tier) >= ti) return 0;
  if (ti <= MASTER) return ti * 400 - r.score;
  return Math.max(0, cutoffOf(target, cutoffs) - r.lp);
}

// One player's climb in one queue. `prev` is what was stored last run (kept while the
// challenge start stays the same; moving the end date keeps it). The goal is fixed on the first update of the climb
// (or once an unranked player gets ranked): the tier after the one they're in then.
// Returns { key, from, target, baseLeft, left, reachedAt }.
// Reaching the target counts once, even if the player drops back later.
export function climbOf(prev, { key, rank, win, now, cutoffs }) {
  const same = prev?.target && String(prev.key).split('|')[0] === String(key).split('|')[0]; // older keys were "start|end"
  let c = same ? { ...prev, key } : null;
  if (!c) {
    if (!rank) return { key, from: null, target: null, baseLeft: null, left: null, reachedAt: null };
    c = { key, from: rank.tier, target: nextTier(rank.tier), baseLeft: null, left: null, reachedAt: null };
  }
  c.left = lpLeft(rank, c.target, cutoffs);
  if (c.baseLeft == null && c.left != null) c.baseLeft = c.left;
  if (c.reachedAt == null && rank && tierIndex(rank.tier) >= tierIndex(c.target) && now < win.endMs) c.reachedAt = now;
  return c;
}

// Order of the board: highest current rank on top (rank.score, Master+ by LP), unranked last.
export function climbPlaces(rows) {
  const sorted = [...rows].sort((a, b) =>
    (b.score ?? -1) - (a.score ?? -1)
    || a.name.localeCompare(b.name));
  sorted.forEach((r, i) => { r.c.place = i + 1; });
  return sorted;
}

// Every player, every queue: sets p.climb[q] and returns the summary for data.json.
export function scoreClimb(players, ch, win, now, cutoffs = {}) {
  const key = `${win.startMs}`;
  const out = { key, end: win.endMs, cutoffs, queues: {} };
  for (const q of CLIMB_QUEUES) {
    const rows = players.map((p) => {
      const c = climbOf(p.climb?.[q], { key, rank: p.ranks?.[q], win, now, cutoffs: cutoffs[q] || {} });
      const s = p.modes?.[q]?.stats;
      c.wins = s?.wins ?? 0; c.losses = (s?.games ?? 0) - (s?.wins ?? 0);
      (p.climb ??= {})[q] = c;
      return { name: p.name, score: p.ranks?.[q]?.score ?? null, c };
    });
    climbPlaces(rows);
    out.queues[q] = { done: rows.filter((r) => r.c.reachedAt != null).length, total: rows.filter((r) => r.c.target).length };
  }
  return out;
}

// "Diamond", "Grandmaster" …
export const tierName = (t) => (t ? t[0] + t.slice(1).toLowerCase() : '');

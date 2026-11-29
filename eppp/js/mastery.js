import { CONFIG } from './config.js';
import { DAY, dayStr, startOfDay } from './util.js';

const SCORE = [0, 0.5, 1, 1];
const ALPHA = 0.4; // weight of the newest answer; recent performance counts most

export const BANDS = {
  new: 'Not started',
  weak: 'Needs work',
  building: 'Building',
  solid: 'Solid',
  mastered: 'Mastered',
};

export function band(mastery, attempts) {
  if (!attempts) return 'new';
  if (mastery < 40) return 'weak';
  if (mastery < 70) return 'building';
  if (mastery < 88) return 'solid';
  return 'mastered';
}

function rollup(concepts, byConcept) {
  let seen = 0, sum = 0;
  for (const c of concepts) {
    const s = byConcept.get(c.id);
    if (s.n) { seen += 1; sum += s.mastery; }
  }
  const total = concepts.length;
  const avgSeen = seen ? Math.round(sum / seen) : 0;
  return {
    total, seen,
    coverage: total ? seen / total : 0,
    avgSeen,
    mastery: total ? Math.round(sum / total) : 0,
    unlocked: total > 0 && seen / total >= CONFIG.unlock.coverage && avgSeen >= CONFIG.unlock.mastery,
  };
}

/** Everything the dashboards need, derived from the attempt log. */
export function computeStats(state, content, now = Date.now()) {
  const byConcept = new Map();
  for (const id of content.conceptOrder) byConcept.set(id, { n: 0, ewma: 0, misses: 0, last: 0, mastery: 0, band: 'new' });

  const firstSeen = new Map(); // itemId -> time of first attempt
  const lastGrade = new Map(); // itemId -> most recent grade
  const days = new Map();      // day -> { n, ok }

  for (const a of state.attempts) {
    const item = content.items.get(a.i);
    if (!firstSeen.has(a.i)) firstSeen.set(a.i, a.t);
    lastGrade.set(a.i, a.g);
    const d = dayStr(a.t);
    const day = days.get(d) || { n: 0, ok: 0 };
    day.n += 1;
    if (a.g > 0) day.ok += 1;
    days.set(d, day);
    if (!item) continue; // item was removed from the bank
    for (const cid of item.concepts) {
      const s = byConcept.get(cid);
      s.ewma = s.n === 0 ? SCORE[a.g] : s.ewma * (1 - ALPHA) + SCORE[a.g] * ALPHA;
      s.n += 1;
      if (a.g === 0) s.misses += 1;
      s.last = a.t;
    }
  }
  for (const s of byConcept.values()) {
    // Confidence grows over the first four answers so one lucky hit is not "mastered".
    s.mastery = Math.round(100 * s.ewma * (0.5 + 0.5 * Math.min(1, s.n / 4)));
    s.band = band(s.mastery, s.n);
  }

  const bySection = new Map();
  const byChapter = new Map();
  for (const ch of content.chapters) {
    for (const sec of ch.sections) bySection.set(sec.id, rollup(sec.concepts, byConcept));
    byChapter.set(ch.id, rollup(ch.sections.flatMap((s) => s.concepts), byConcept));
  }
  const overall = rollup([...content.concepts.values()], byConcept);

  // Study streak: consecutive days ending today (or yesterday if today has not started).
  let streak = 0;
  let cursor = startOfDay(now);
  if (!days.has(dayStr(cursor))) cursor -= DAY;
  while (days.has(dayStr(cursor))) { streak += 1; cursor -= DAY; }

  let weekN = 0, weekOk = 0;
  for (let i = 0; i < 7; i++) {
    const d = days.get(dayStr(startOfDay(now) - i * DAY));
    if (d) { weekN += d.n; weekOk += d.ok; }
  }

  const today = dayStr(now);
  let newToday = 0;
  for (const t of firstSeen.values()) if (dayStr(t) === today) newToday += 1;

  const weakest = content.conceptOrder
    .map((id) => ({ id, ...byConcept.get(id) }))
    .filter((s) => s.n > 0 && s.mastery < 70)
    .sort((a, b) => a.mastery - b.mastery || b.misses - a.misses);

  return {
    byConcept, bySection, byChapter, overall, firstSeen, lastGrade, days, streak, weakest,
    today: days.get(today) || { n: 0, ok: 0 },
    newToday,
    week: { n: weekN, ok: weekOk },
    itemsSeen: [...firstSeen.keys()].filter((id) => content.items.has(id)).length,
  };
}

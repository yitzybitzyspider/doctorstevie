import { inScope, TYPE_RANK, FREE_TYPES } from './content.js';
import { dayStr, shuffle } from './util.js';

export const MODES = {
  daily: 'Today’s session',
  weak: 'Weak spots',
  missed: 'Missed last time',
  new: 'New material',
  all: 'Mixed practice',
};

/** Unseen items in the order they should be introduced. */
function newItems(app, pool, budget) {
  const { content } = app;
  const stats = app.stats();
  const unseen = pool.filter((it) => !stats.firstSeen.has(it.id));
  const perConcept = new Map();
  for (const it of unseen) {
    const cid = it.concepts[0];
    if (!perConcept.has(cid)) perConcept.set(cid, []);
    perConcept.get(cid).push(it);
  }
  for (const list of perConcept.values()) list.sort((a, b) => TYPE_RANK[a.type] - TYPE_RANK[b.type]);

  // An item is ready when its concepts have been met through an easier item first.
  const ready = (it) => {
    if (TYPE_RANK[it.type] < 3) return true;
    return it.concepts.every((cid) => {
      if (stats.byConcept.get(cid).n > 0) return true;
      return !content.itemsByConcept.get(cid).some((o) => TYPE_RANK[o.type] < 3);
    });
  };

  const order = content.conceptOrder.filter((cid) => perConcept.has(cid));
  const started = order.filter((cid) => stats.byConcept.get(cid).n > 0);
  const fresh = order.filter((cid) => stats.byConcept.get(cid).n === 0);
  const next = (cid) => {
    const list = perConcept.get(cid);
    const idx = list.findIndex(ready);
    return idx >= 0 ? list.splice(idx, 1)[0] : null;
  };

  // Alternate between deepening concepts already started and opening new ones.
  const out = [];
  let a = 0, b = 0, turn = 0, stalled = 0;
  while (out.length < budget && stalled < 2) {
    const fromStarted = turn % 2 === 0;
    const list = fromStarted ? started : fresh;
    let picked = null;
    if (list.length) {
      for (let tries = 0; tries < list.length && !picked; tries++) {
        const idx = fromStarted ? a++ % list.length : b++ % list.length;
        picked = next(list[idx]);
      }
    }
    if (picked) { out.push(picked); stalled = 0; } else stalled += 1;
    turn += 1;
  }
  return out;
}

/** Spread items so the same concept does not come up twice in a row where avoidable. */
function spread(items) {
  const out = [];
  const rest = items.slice();
  while (rest.length) {
    const prev = out[out.length - 1];
    let idx = prev ? rest.findIndex((it) => it.concepts[0] !== prev.concepts[0]) : 0;
    if (idx < 0) idx = 0;
    out.push(rest.splice(idx, 1)[0]);
  }
  return out;
}

/**
 * Build a study queue.
 * mode: daily | weak | missed | new | all
 * scope: { chapter?, section?, concept? }
 * types: optional list of item types to include
 */
export function buildQueue(app, { mode = 'daily', scope = null, types = null, size } = {}) {
  const { content, store } = app;
  const state = store.state;
  const stats = app.stats();
  const now = Date.now();
  const today = dayStr(now);
  size = size || state.settings.sessionSize;

  const pool = [...content.items.values()].filter((it) => inScope(it, scope) && (!types || types.includes(it.type)));
  const doneToday = new Set(state.attempts.filter((a) => dayStr(a.t) === today).map((a) => a.i));

  const due = pool
    .filter((it) => state.cards[it.id] && state.cards[it.id].due <= now)
    .sort((x, y) => state.cards[x.id].due - state.cards[y.id].due);

  const weakIds = new Set(stats.weakest.map((w) => w.id));
  const weak = () => shuffle(pool.filter((it) => it.concepts.some((c) => weakIds.has(c)) && !doneToday.has(it.id)))
    .sort((x, y) => stats.byConcept.get(x.concepts[0]).mastery - stats.byConcept.get(y.concepts[0]).mastery);

  let queue;
  if (mode === 'weak') {
    queue = weak();
  } else if (mode === 'missed') {
    queue = pool.filter((it) => stats.lastGrade.get(it.id) === 0);
  } else if (mode === 'new') {
    queue = newItems(app, pool, size);
  } else if (mode === 'all') {
    queue = shuffle(pool);
  } else {
    const picked = new Set();
    const add = (list, limit) => {
      const out = [];
      for (const it of list) {
        if (out.length >= limit) break;
        if (!picked.has(it.id)) { picked.add(it.id); out.push(it); }
      }
      return out;
    };
    const reviews = add(due, size);
    const newBudget = scope ? size : Math.max(0, app.plan().dailyNew - stats.newToday);
    const fresh = add(newItems(app, pool, newBudget), Math.max(0, size - reviews.length));
    const extra = add(weak(), Math.max(0, size - reviews.length - fresh.length));
    // Weave new material in among the reviews rather than stacking it at the end.
    queue = [];
    const a = [...reviews, ...extra], b = fresh.slice();
    const every = b.length ? Math.max(1, Math.floor(a.length / b.length)) : 0;
    while (a.length || b.length) {
      for (let i = 0; i < Math.max(1, every) && a.length; i++) queue.push(a.shift());
      if (b.length) queue.push(b.shift());
    }
  }
  return spread(queue.slice(0, size));
}

/** After a miss, pick a different item on the same concept to re-test it within the session. */
export function siblingFor(app, item, exclude) {
  const { content, store } = app;
  const today = dayStr();
  const doneToday = new Set(store.state.attempts.filter((a) => dayStr(a.t) === today).map((a) => a.i));
  const options = content.itemsByConcept.get(item.concepts[0])
    .filter((o) => o.id !== item.id && !exclude.has(o.id) && !doneToday.has(o.id));
  const quick = options.filter((o) => !FREE_TYPES.includes(o.type));
  return (quick.length ? quick : options)[0] || null;
}

/** Counts shown on the Today screen. */
export function dailyCounts(app) {
  const { content, store } = app;
  const stats = app.stats();
  const now = Date.now();
  let due = 0, unseen = 0;
  for (const it of content.items.values()) {
    const card = store.state.cards[it.id];
    if (card && card.due <= now) due += 1;
    if (!stats.firstSeen.has(it.id)) unseen += 1;
  }
  const newLeft = Math.min(unseen, Math.max(0, app.plan().dailyNew - stats.newToday));
  return { due, newLeft, unseen, weak: stats.weakest.length };
}

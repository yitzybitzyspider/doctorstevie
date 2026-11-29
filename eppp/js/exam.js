import { CONFIG } from './config.js';
import { inScope } from './content.js';
import { shuffle } from './util.js';

export const EXAM_KIND = { weekly: 'Weekly exam', section: 'Section exam', full: 'Full mock exam' };
const SIZE = { weekly: 50, section: 25, full: 225 };

/** Sections that have reached the unlock threshold. */
export function unlockedSections(app) {
  const stats = app.stats();
  return [...app.content.sections.values()].filter((s) => stats.bySection.get(s.id).unlocked);
}

/** Choose questions for an exam. Only multiple-choice items are used, as on the real test. */
export function buildExam(app, kind, scope = null) {
  const { content, store } = app;
  const stats = app.stats();
  let pool = [...content.items.values()].filter((it) => it.type === 'mcq' && inScope(it, scope));

  if (kind === 'weekly') {
    const open = new Set(unlockedSections(app).map((s) => s.id));
    const started = pool.filter((it) => stats.bySection.get(it.section).seen > 0);
    const unlocked = pool.filter((it) => open.has(it.section));
    pool = unlocked.length ? unlocked : started.length ? started : pool;
  }

  // Prefer questions that have not appeared in an earlier exam.
  const used = new Set(store.state.exams.flatMap((e) => e.items.map((x) => x.i)));
  const ordered = [...shuffle(pool.filter((it) => !used.has(it.id))), ...shuffle(pool.filter((it) => used.has(it.id)))];
  const size = Math.min(SIZE[kind], ordered.length);

  let picked;
  if (kind === 'full') {
    // Match the official weighting of each content domain as far as the bank allows.
    const chapterDomain = new Map(content.chapters.map((c) => [c.id, c.domain]));
    const taken = new Set();
    picked = [];
    for (const d of content.domains) {
      const want = Math.round((d.weight / 100) * size);
      for (const it of ordered) {
        if (picked.length >= size || picked.filter((p) => chapterDomain.get(p.chapter) === d.id).length >= want) break;
        if (chapterDomain.get(it.chapter) === d.id && !taken.has(it.id)) { taken.add(it.id); picked.push(it); }
      }
    }
    for (const it of ordered) {
      if (picked.length >= size) break;
      if (!taken.has(it.id)) { taken.add(it.id); picked.push(it); }
    }
  } else {
    picked = ordered.slice(0, size);
  }

  picked = shuffle(picked);
  return {
    id: `x${Date.now().toString(36)}`,
    kind,
    title: scope?.section ? content.sections.get(scope.section).title
      : scope?.chapter ? content.chapters.find((c) => c.id === scope.chapter).title
      : EXAM_KIND[kind],
    t0: Date.now(),
    seconds: picked.length * CONFIG.secondsPerQuestion,
    pos: 0,
    // o = the order the options are shown in, fixed for the whole exam so position is never a cue.
    items: picked.map((it) => ({ i: it.id, pick: null, flag: false, o: shuffle(it.choices.map((_, n) => n)) })),
  };
}

/** Score a finished exam and break the result down by section. */
export function scoreExam(app, exam) {
  const { content } = app;
  const sections = new Map();
  let correct = 0;
  for (const row of exam.items) {
    const item = content.items.get(row.i);
    row.ok = !!item && row.pick === item.answer;
    if (row.ok) correct += 1;
    if (!item) continue;
    const s = sections.get(item.section) || { n: 0, ok: 0 };
    s.n += 1;
    if (row.ok) s.ok += 1;
    sections.set(item.section, s);
  }
  return {
    id: exam.id, kind: exam.kind, title: exam.title, t0: exam.t0, t1: Date.now(),
    n: exam.items.length, correct,
    items: exam.items.map(({ i, pick, ok, flag }) => ({ i, pick, ok, flag })),
    sections: [...sections].map(([id, s]) => ({ id, ...s })),
  };
}

import { h, pct, fmtDate } from '../util.js';
import { BANDS } from '../mastery.js';
import { masteryBar } from './today.js';

/** Where things stand: by chapter, section and concept, plus the lists that drive remediation. */
export function progressView(app, params) {
  const { content, store } = app;
  const stats = app.stats();

  const chapters = content.chapters.map((ch) => {
    const cs = stats.byChapter.get(ch.id);
    return h('details', { class: 'card tree', open: params.chapter === ch.id || content.chapters.length === 1 },
      h('summary', null,
        h('span', { class: 'rowlink-title' }, ch.number ? `${ch.number}. ${ch.title}` : ch.title),
        masteryBar(cs.mastery, cs.coverage), h('span', { class: 'num' }, `${cs.mastery}%`)),
      ch.sections.map((sec) => {
        const ss = stats.bySection.get(sec.id);
        return h('details', { class: 'tree-section' },
          h('summary', null,
            h('span', { class: 'rowlink-title' }, sec.title),
            h('span', { class: 'muted' }, `${ss.seen}/${ss.total} studied`),
            masteryBar(ss.mastery, ss.coverage), h('span', { class: 'num' }, `${ss.mastery}%`)),
          sec.concepts.map((c) => {
            const s = stats.byConcept.get(c.id);
            return h('a', { class: 'rowlink', href: `#/library?concept=${encodeURIComponent(c.id)}` },
              h('span', { class: 'rowlink-title' }, c.title),
              h('span', { class: `chip band-${s.band}` }, BANDS[s.band]),
              h('span', { class: 'num' }, s.n ? `${s.mastery}%` : '–'));
          }),
          h('div', { class: 'row' }, h('a', { class: 'btn btn-quiet', href: `#/study?mode=all&section=${sec.id}` }, 'Practise this section')));
      }));
  });

  const weak = stats.weakest.slice(0, 12);
  const flagged = Object.keys(store.state.flags).filter((id) => content.concepts.has(id));
  const copyBtn = h('button', {
    class: 'btn btn-quiet', type: 'button',
    onclick: async () => {
      const text = flagged.map((id) => {
        const c = content.concepts.get(id);
        const s = stats.byConcept.get(id);
        const note = store.state.notes[id] ? `\n  Her note: ${store.state.notes[id]}` : '';
        return `- ${c.title} [${id}] — mastery ${s.mastery}%, ${s.misses} misses${note}`;
      }).join('\n');
      await navigator.clipboard.writeText(`Concepts flagged for a better explanation:\n${text}`);
      copyBtn.textContent = 'Copied';
    },
  }, 'Copy list');

  return h('div', { class: 'stack' },
    h('h1', null, 'Progress'),
    h('section', { class: 'tiles' },
      tile(`${stats.overall.mastery}%`, 'overall mastery'),
      tile(`${stats.overall.seen}/${stats.overall.total}`, 'concepts studied'),
      tile(stats.week.n ? `${pct(stats.week.ok, stats.week.n)}%` : '–', 'correct, last 7 days'),
      tile(store.state.attempts.length, 'answers logged')),
    chapters.length ? chapters : h('p', { class: 'muted' }, 'No content yet.'),
    h('div', { class: 'grid2' },
      h('section', { class: 'card' },
        h('h2', null, 'Needs the most work'),
        weak.length ? [weak.map((w) => h('a', { class: 'rowlink', href: `#/library?concept=${encodeURIComponent(w.id)}` },
          h('span', { class: 'rowlink-title' }, content.concepts.get(w.id).title),
          h('span', { class: 'muted' }, `${w.misses} missed`),
          h('span', { class: 'num' }, `${w.mastery}%`))),
          h('div', { class: 'row' }, h('a', { class: 'btn btn-primary', href: '#/study?mode=weak' }, 'Drill these'))]
          : h('p', { class: 'muted' }, 'Nothing below 70% yet.')),
      h('section', { class: 'card' },
        h('h2', null, 'Flagged for a better explanation'),
        flagged.length ? [flagged.map((id) => h('a', { class: 'rowlink', href: `#/library?concept=${encodeURIComponent(id)}` },
          h('span', { class: 'rowlink-title' }, content.concepts.get(id).title),
          h('span', { class: 'muted' }, fmtDate(store.state.flags[id].t)))),
          h('div', { class: 'row' }, copyBtn)]
          : h('p', { class: 'muted' }, 'When an explanation does not land, flag it and it will be queued here for a rewrite.'))));
}

function tile(value, label) {
  return h('div', { class: 'tile' }, h('span', { class: 'tile-num' }, value), h('span', { class: 'tile-label' }, label));
}

import { h, rich } from '../util.js';
import { BANDS } from '../mastery.js';
import { TYPE_LABEL } from '../content.js';

/** The study guide itself: every concept with its explanations, readable without being quizzed. */
export function libraryView(app, params) {
  const { content } = app;
  if (params.concept && content.concepts.has(params.concept)) return conceptPage(app, content.concepts.get(params.concept));
  const stats = app.stats();

  const search = h('input', { type: 'search', placeholder: 'Search concepts…', 'aria-label': 'Search concepts' });
  const list = h('div', { class: 'stack' });
  const paint = () => {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren(...content.chapters.map((ch) => {
      const sections = ch.sections.map((sec) => {
        const hits = sec.concepts.filter((c) => !q || `${c.title} ${c.summary || ''}`.toLowerCase().includes(q));
        if (!hits.length) return null;
        return h('div', null,
          h('p', { class: 'label' }, sec.title),
          hits.map((c) => {
            const s = stats.byConcept.get(c.id);
            return h('a', { class: 'rowlink', href: `#/library?concept=${encodeURIComponent(c.id)}` },
              h('span', { class: 'rowlink-title' }, c.title),
              h('span', { class: `chip band-${s.band}` }, BANDS[s.band]));
          }));
      }).filter(Boolean);
      return sections.length ? h('section', { class: 'card' }, h('h2', null, ch.number ? `Chapter ${ch.number}: ${ch.title}` : ch.title), sections) : null;
    }).filter(Boolean));
    if (!list.children.length) list.append(h('p', { class: 'muted' }, q ? 'No concepts match that search.' : 'No content yet.'));
  };
  search.addEventListener('input', paint);
  paint();
  return h('div', { class: 'stack' }, h('h1', null, 'Library'), search, list);
}

function conceptPage(app, c) {
  const { content, store } = app;
  const s = app.stats().byConcept.get(c.id);
  const section = content.sections.get(c.section);
  const chapter = content.chapters.find((ch) => ch.id === c.chapter);
  const items = content.itemsByConcept.get(c.id);
  const kinds = [...new Set(items.map((i) => TYPE_LABEL[i.type]))];

  const note = h('textarea', { rows: 4, placeholder: 'How would you put this in your own words?', 'aria-label': 'Your note' });
  note.value = store.state.notes[c.id] || '';
  const saved = h('span', { class: 'muted', role: 'status' });
  note.addEventListener('change', () => {
    store.update((st) => { if (note.value.trim()) st.notes[c.id] = note.value.trim(); else delete st.notes[c.id]; });
    saved.textContent = 'Saved';
  });

  const flagBtn = h('button', { class: 'btn btn-quiet', type: 'button' });
  const paintFlag = () => { flagBtn.textContent = store.state.flags[c.id] ? 'Flagged for a better explanation ✓' : 'This still doesn’t click'; };
  flagBtn.addEventListener('click', () => {
    store.update((st) => { if (st.flags[c.id]) delete st.flags[c.id]; else st.flags[c.id] = { t: Date.now() }; });
    paintFlag();
  });
  paintFlag();

  return h('div', { class: 'stack narrow' },
    h('a', { class: 'back', href: '#/library' }, '← Library'),
    h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, `${chapter.title} · ${section.title}`),
      h('h1', null, c.title),
      h('p', null, h('span', { class: `chip band-${s.band}` }, BANDS[s.band]), s.n ? h('span', { class: 'muted' }, `  ${s.mastery}% mastery · ${s.n} answers · ${s.misses} missed`) : null),
      c.summary ? h('div', { class: 'summary' }, rich(c.summary)) : null,
      c.explain ? h('div', null, h('p', { class: 'label' }, 'The fuller picture'), rich(c.explain)) : null,
      c.explainAlt.map((alt, i) => h('div', { class: 'alt' }, h('p', { class: 'label' }, c.explainAlt.length > 1 ? `Another way to see it (${i + 1})` : 'Another way to see it'), rich(alt))),
      c.confusions.length ? h('div', null, h('p', { class: 'label' }, 'Easy to mix up'), h('ul', null, c.confusions.map((t) => h('li', null, t)))) : null,
      c.related.filter((id) => content.concepts.has(id)).length ? h('div', null,
        h('p', { class: 'label' }, 'Related'),
        h('div', { class: 'row' }, c.related.filter((id) => content.concepts.has(id)).map((id) => h('a', { class: 'chip', href: `#/library?concept=${encodeURIComponent(id)}` }, content.concepts.get(id).title)))) : null,
      h('div', { class: 'row' },
        items.length ? h('a', { class: 'btn btn-primary', href: `#/study?mode=all&concept=${encodeURIComponent(c.id)}` }, `Practise (${items.length})`) : null,
        flagBtn),
      kinds.length ? h('p', { class: 'muted' }, `Question types: ${kinds.join(', ')}.`) : null),
    h('section', { class: 'card' },
      h('h2', null, 'Your note'),
      note, saved));
}

import { h } from '../util.js';
import { buildQueue, siblingFor, MODES } from '../session.js';
import { mountItem } from '../renderers.js';
import { TYPE_LABEL } from '../content.js';

/** Runs a study session: one item at a time, re-testing misses before the session ends. */
export function studyView(app, params) {
  const { content } = app;
  const launch = app.launch;
  app.launch = null;

  const scope = (params.chapter || params.section || params.concept)
    ? { chapter: params.chapter, section: params.section, concept: params.concept } : null;
  const mode = params.mode || 'daily';
  const types = params.types ? params.types.split(',') : null;
  const queue = launch?.items
    ? launch.items.map((id) => content.items.get(id)).filter(Boolean)
    : buildQueue(app, { mode, scope, types });
  const title = launch?.title || scopeTitle(content, scope) || MODES[mode] || 'Practice';

  const root = h('div', { class: 'stack narrow' });
  if (!queue.length) {
    root.append(h('section', { class: 'card' },
      h('h1', null, title),
      h('p', { class: 'muted' }, mode === 'daily' ? 'Nothing is due right now. You are caught up.' : 'No questions match that selection yet.'),
      h('div', { class: 'row' }, h('a', { class: 'btn btn-primary', href: '#/study?mode=all' }, 'Mixed practice'), h('a', { class: 'btn', href: '#/today' }, 'Back to today'))));
    return root;
  }

  const inQueue = new Set(queue.map((q) => q.id));
  const retests = new Map(); // conceptId -> number of re-tests added
  const results = [];
  let pos = 0;

  const progress = h('div', { class: 'progress' }, h('span', { class: 'progress-fill' }));
  const count = h('span', { class: 'muted' });
  const stage = h('section', { class: 'card item' });
  root.append(
    h('div', { class: 'session-head' }, h('strong', null, title), count, h('a', { class: 'btn btn-quiet', href: '#/today' }, 'End session')),
    progress, stage);

  function next() {
    if (pos >= queue.length) return finish();
    count.textContent = `${pos + 1} of ${queue.length}`;
    progress.firstChild.style.width = `${Math.round((pos / queue.length) * 100)}%`;
    const item = queue[pos];
    mountItem(app, stage, item, (result) => {
      app.record(item, result, launch?.mode || mode);
      results.push({ item, g: result.g });
      if (result.g === 0) {
        const cid = item.concepts[0];
        const n = retests.get(cid) || 0;
        if (n < 2) {
          // Re-test the idea a few questions later, with a different item where one exists.
          const again = siblingFor(app, item, inQueue) || item;
          inQueue.add(again.id);
          queue.splice(Math.min(queue.length, pos + 4), 0, again);
          retests.set(cid, n + 1);
        }
      }
      pos += 1;
      window.scrollTo({ top: 0 });
      next();
    });
  }

  function finish() {
    const right = results.filter((r) => r.g > 0).length;
    const missed = [...new Set(results.filter((r) => r.g === 0).flatMap((r) => r.item.concepts))];
    progress.firstChild.style.width = '100%';
    count.textContent = 'Done';
    stage.replaceChildren(
      h('h1', null, 'Session complete'),
      h('p', null, `${right} of ${results.length} answered correctly.`),
      missed.length ? h('div', null,
        h('p', { class: 'label' }, 'Worth another look'),
        missed.map((cid) => h('a', { class: 'rowlink', href: `#/library?concept=${encodeURIComponent(cid)}` },
          h('span', { class: 'rowlink-title' }, content.concepts.get(cid).title), h('span', { class: 'muted' }, 'Read')))) : null,
      h('div', { class: 'row' },
        h('a', { class: 'btn btn-primary', href: '#/today' }, 'Back to today'),
        h('button', { class: 'btn', type: 'button', onclick: () => app.rerender() }, 'Another round')));
  }

  next();
  return root;
}

function scopeTitle(content, scope) {
  if (!scope) return null;
  if (scope.concept) return content.concepts.get(scope.concept)?.title;
  if (scope.section) return content.sections.get(scope.section)?.title;
  return content.chapters.find((c) => c.id === scope.chapter)?.title;
}

/** Drill builder: choose what to practise and how. */
export function drillView(app) {
  const { content } = app;
  const scopeSel = h('select', { id: 'scope' }, h('option', { value: '' }, 'Everything'));
  for (const ch of content.chapters) {
    scopeSel.append(h('option', { value: `chapter=${ch.id}` }, ch.number ? `Chapter ${ch.number}: ${ch.title}` : ch.title));
    for (const s of ch.sections) scopeSel.append(h('option', { value: `section=${s.id}` }, ` ${s.title}`));
  }
  const modeSel = h('select', { id: 'mode' }, Object.entries(MODES).map(([v, label]) => h('option', { value: v, selected: v === 'all' }, label)));
  const present = new Set([...content.items.values()].map((i) => i.type));
  const typeBoxes = Object.entries(TYPE_LABEL).filter(([t]) => present.has(t)).map(([t, label]) => {
    const box = h('input', { type: 'checkbox', value: t, id: `t-${t}`, checked: true });
    return { box, el: h('label', { class: 'check', for: `t-${t}` }, box, ' ', label) };
  });

  const start = () => {
    const types = typeBoxes.filter((t) => t.box.checked).map((t) => t.box.value);
    const parts = [`mode=${modeSel.value}`];
    if (scopeSel.value) parts.push(scopeSel.value);
    if (types.length && types.length < typeBoxes.length) parts.push(`types=${types.join(',')}`);
    app.go(`#/study?${parts.join('&')}`);
  };

  return h('div', { class: 'stack narrow' },
    h('section', { class: 'card' },
      h('h1', null, 'Drill'),
      h('p', { class: 'muted' }, 'Pick a topic, the kind of practice, and the question types.'),
      h('label', { class: 'field', for: 'scope' }, 'Topic', scopeSel),
      h('label', { class: 'field', for: 'mode' }, 'Practice', modeSel),
      h('fieldset', { class: 'field' }, h('legend', null, 'Question types'), typeBoxes.map((t) => t.el)),
      h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: start }, 'Start'))));
}

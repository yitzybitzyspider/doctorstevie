import { FREE_TYPES, TYPE_LABEL } from './content.js';
import { GRADE_LABEL } from './srs.js';
import { h, rich, shuffle, normalize } from './util.js';

const LETTERS = 'ABCDEFGH';

const FREE_HINT = {
  own_words: 'Write it the way you would say it out loud. No notes.',
  explain: 'Same idea, different angle. Avoid the textbook wording.',
  compare: 'Say what they share, then what sets them apart.',
  connect: 'Show how these ideas fit together.',
};

/** Teaching panel shown after an answer: why, the fuller explanation, another angle, common mix-ups. */
export function explainPanel(app, item, { open = false } = {}) {
  const { content, store } = app;
  const wrap = h('div', { class: 'explain' });
  if (item.rationale) wrap.append(h('div', { class: 'rationale' }, h('p', { class: 'label' }, 'Why'), rich(item.rationale)));

  for (const cid of item.concepts) {
    const c = content.concepts.get(cid);
    const box = h('details', { class: 'concept-box', open });
    box.append(h('summary', null, c.title));
    if (c.summary) box.append(h('div', { class: 'summary' }, rich(c.summary)));
    if (c.explain) box.append(h('div', null, h('p', { class: 'label' }, 'The fuller picture'), rich(c.explain)));

    if (c.explainAlt.length) {
      let n = 0;
      const slot = h('div', { class: 'alt' });
      const btn = h('button', {
        class: 'btn btn-quiet', type: 'button',
        onclick: () => {
          slot.replaceChildren(h('p', { class: 'label' }, `Another way to see it (${(n % c.explainAlt.length) + 1} of ${c.explainAlt.length})`), rich(c.explainAlt[n % c.explainAlt.length]));
          n += 1;
          btn.textContent = c.explainAlt.length > 1 ? 'Show me another' : 'Explain it another way';
        },
      }, 'Explain it another way');
      box.append(slot, btn);
    }
    if (c.confusions.length) {
      box.append(h('div', null, h('p', { class: 'label' }, 'Easy to mix up'), h('ul', null, c.confusions.map((t) => h('li', null, t)))));
    }
    if (store.state.notes[cid]) {
      box.append(h('div', { class: 'own-note' }, h('p', { class: 'label' }, 'Your note'), rich(store.state.notes[cid])));
    }

    const flagged = () => !!store.state.flags[cid];
    const flagBtn = h('button', { class: 'btn btn-quiet', type: 'button' });
    const paint = () => { flagBtn.textContent = flagged() ? 'Flagged for a better explanation ✓' : 'This still doesn’t click'; };
    flagBtn.addEventListener('click', () => {
      store.update((s) => { if (s.flags[cid]) delete s.flags[cid]; else s.flags[cid] = { t: Date.now() }; });
      paint();
    });
    paint();
    box.append(h('div', { class: 'row' }, flagBtn, h('a', { class: 'btn btn-quiet', href: `#/library?concept=${encodeURIComponent(cid)}` }, 'Open in library')));
    wrap.append(box);
  }
  return wrap;
}

function gradeButtons(onPick, suggested) {
  return h('div', { class: 'grades' }, GRADE_LABEL.map((label, g) =>
    h('button', { class: `btn grade g${g}${g === suggested ? ' suggested' : ''}`, type: 'button', onclick: () => onPick(g) }, label)));
}

function verdict(ok, text) {
  return h('p', { class: `verdict ${ok ? 'ok' : 'no'}`, role: 'status' }, text || (ok ? 'Correct' : 'Not quite'));
}

/* ---------- Multiple choice ---------- */
function mcq(app, item, done) {
  const t0 = Date.now();
  let pick = null, locked = false;
  const guess = h('input', { type: 'checkbox', id: 'guess' });
  const after = h('div');
  // Shuffle the display order so position is never a cue; item.answer stays the source index.
  const order = shuffle(item.choices.map((_, i) => i));
  const buttons = order.map((src, pos) => h('button', {
    class: 'choice', type: 'button',
    onclick: () => {
      if (locked) return;
      pick = src;
      buttons.forEach((b, j) => b.classList.toggle('picked', j === pos));
      check.disabled = false;
    },
  }, h('span', { class: 'letter' }, LETTERS[pos]), h('span', null, item.choices[src])));

  const check = h('button', {
    class: 'btn btn-primary', type: 'button', disabled: true,
    onclick: () => {
      locked = true;
      const ok = pick === item.answer;
      const ms = Date.now() - t0;
      buttons.forEach((b, pos) => {
        const src = order[pos];
        b.disabled = true;
        if (src === item.answer) b.classList.add('right');
        else if (src === pick) b.classList.add('wrong');
        const note = item.choiceNotes?.[src];
        if (note) b.append(h('span', { class: 'choice-note' }, note));
      });
      controls.remove();
      const finish = (g) => done({ g, ms, q: guess.checked || undefined, pick });
      after.append(
        verdict(ok, ok && guess.checked ? 'Correct, and marked as a guess, so it will come back sooner.' : null),
        explainPanel(app, item, { open: !ok }),
        ok && !guess.checked
          ? h('div', { class: 'row end' },
              h('button', { class: 'btn', type: 'button', onclick: () => finish(3) }, 'Too easy'),
              h('button', { class: 'btn btn-primary', type: 'button', onclick: () => finish(2) }, 'Next'))
          : h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => finish(ok ? 1 : 0) }, 'Next')));
    },
  }, 'Check');

  const controls = h('div', { class: 'row end' }, h('label', { class: 'check', for: 'guess' }, guess, ' I’m guessing'), check);
  return h('div', null,
    item.scenario ? h('div', { class: 'scenario' }, rich(item.scenario)) : null,
    h('div', { class: 'stem' }, rich(item.stem)),
    h('div', { class: 'choices' }, buttons),
    controls, after);
}

/* ---------- Flashcard ---------- */
function flashcard(app, item, done) {
  const t0 = Date.now();
  const after = h('div');
  const show = h('button', {
    class: 'btn btn-primary', type: 'button',
    onclick: () => {
      const ms = Date.now() - t0;
      show.remove();
      after.append(
        h('div', { class: 'answer' }, rich(item.back)),
        explainPanel(app, item),
        h('p', { class: 'label' }, 'How well did you know it?'),
        gradeButtons((g) => done({ g, ms })));
    },
  }, 'Show answer');
  return h('div', null, h('div', { class: 'stem' }, rich(item.front)), h('p', { class: 'muted' }, 'Say the answer to yourself first.'), show, after);
}

/* ---------- Fill in the blank ---------- */
function cloze(app, item, done) {
  const t0 = Date.now();
  const inputs = [];
  const line = h('p', { class: 'stem cloze' });
  item.text.split(/(\{\{.+?\}\})/).forEach((part) => {
    const m = part.match(/^\{\{(.+?)\}\}$/);
    if (!m) return line.append(part);
    const accepted = m[1].split('|').map((s) => s.trim());
    const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', size: Math.max(8, accepted[0].length + 2), 'aria-label': 'Blank' });
    inputs.push({ input, accepted });
    line.append(input);
  });
  const after = h('div');
  const check = h('button', {
    class: 'btn btn-primary', type: 'button',
    onclick: () => {
      const ms = Date.now() - t0;
      let ok = true;
      for (const { input, accepted } of inputs) {
        const hit = accepted.some((a) => normalize(a) === normalize(input.value));
        ok = ok && hit;
        input.disabled = true;
        input.classList.add(hit ? 'right' : 'wrong');
        if (!hit) input.after(h('span', { class: 'fix' }, accepted[0]));
      }
      check.remove();
      after.append(
        verdict(ok),
        explainPanel(app, item, { open: !ok }),
        h('div', { class: 'row end' },
          ok ? null : h('button', { class: 'btn', type: 'button', onclick: () => done({ g: 2, ms }) }, 'I had it right'),
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => done({ g: ok ? 2 : 0, ms }) }, 'Next')));
    },
  }, 'Check');
  line.addEventListener('keydown', (e) => { if (e.key === 'Enter' && check.isConnected) check.click(); });
  return h('div', null, line, check, after);
}

/* ---------- Written answers, self-graded against a model answer ---------- */
function free(app, item, done) {
  const t0 = Date.now();
  const box = h('textarea', { rows: 6, placeholder: 'Type your answer…', 'aria-label': 'Your answer' });
  const after = h('div');
  const show = h('button', {
    class: 'btn btn-primary', type: 'button',
    onclick: () => {
      const ms = Date.now() - t0;
      box.readOnly = true;
      show.remove();
      const points = item.keyPoints || [];
      const ticks = points.map((p, i) => h('input', { type: 'checkbox', id: `kp${i}` }));
      const gradeSlot = h('div');
      const paint = () => {
        const share = points.length ? ticks.filter((t) => t.checked).length / points.length : null;
        const suggested = share == null ? undefined : share === 1 ? 3 : share >= 0.7 ? 2 : share >= 0.4 ? 1 : 0;
        gradeSlot.replaceChildren(gradeButtons((g) => done({ g, ms, x: box.value.trim().slice(0, 1500) || undefined }), suggested));
      };
      ticks.forEach((t) => t.addEventListener('change', paint));
      after.append(
        h('div', { class: 'answer' }, h('p', { class: 'label' }, 'Model answer'), rich(item.model)),
        points.length ? h('div', { class: 'keypoints' },
          h('p', { class: 'label' }, 'Tick each point your answer covered'),
          points.map((p, i) => h('label', { class: 'check', for: `kp${i}` }, ticks[i], ' ', p))) : null,
        explainPanel(app, item),
        h('p', { class: 'label' }, 'Grade yourself'),
        gradeSlot);
      paint();
    },
  }, 'Compare with model answer');
  return h('div', null,
    h('div', { class: 'stem' }, rich(item.prompt)),
    h('p', { class: 'muted' }, FREE_HINT[item.type]),
    box, show, after);
}

/* ---------- Put in order ---------- */
function order(app, item, done) {
  const t0 = Date.now();
  let current = shuffle(item.sequence);
  if (current.every((v, i) => v === item.sequence[i]) && current.length > 1) current.reverse();
  const list = h('ol', { class: 'order' });
  const after = h('div');
  let locked = false;
  const paint = () => {
    list.replaceChildren(...current.map((text, i) => h('li', null,
      h('span', null, text),
      locked ? null : h('span', { class: 'move' },
        h('button', { type: 'button', 'aria-label': `Move ${text} up`, disabled: i === 0, onclick: () => { [current[i - 1], current[i]] = [current[i], current[i - 1]]; paint(); } }, '↑'),
        h('button', { type: 'button', 'aria-label': `Move ${text} down`, disabled: i === current.length - 1, onclick: () => { [current[i + 1], current[i]] = [current[i], current[i + 1]]; paint(); } }, '↓')))));
  };
  paint();
  const check = h('button', {
    class: 'btn btn-primary', type: 'button',
    onclick: () => {
      const ms = Date.now() - t0;
      const ok = current.every((v, i) => v === item.sequence[i]);
      locked = true;
      paint();
      [...list.children].forEach((li, i) => li.classList.add(current[i] === item.sequence[i] ? 'right' : 'wrong'));
      check.remove();
      after.append(
        verdict(ok),
        ok ? null : h('div', { class: 'answer' }, h('p', { class: 'label' }, 'Correct order'), h('ol', null, item.sequence.map((s) => h('li', null, s)))),
        explainPanel(app, item, { open: !ok }),
        h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => done({ g: ok ? 2 : 0, ms }) }, 'Next')));
    },
  }, 'Check');
  return h('div', null, h('div', { class: 'stem' }, rich(item.prompt)), list, check, after);
}

/* ---------- Match ---------- */
function match(app, item, done) {
  const t0 = Date.now();
  const options = shuffle(item.pairs.map((p) => p[1]));
  const rows = item.pairs.map(([left, right], i) => {
    const select = h('select', { 'aria-label': `Match for ${left}` },
      h('option', { value: '' }, 'Choose…'), options.map((o) => h('option', { value: o }, o)));
    return { left, right, select, row: h('div', { class: 'match-row' }, h('span', { class: 'match-left' }, left), select) };
  });
  const after = h('div');
  const check = h('button', {
    class: 'btn btn-primary', type: 'button',
    onclick: () => {
      const ms = Date.now() - t0;
      let hits = 0;
      for (const r of rows) {
        const hit = r.select.value === r.right;
        if (hit) hits += 1;
        r.select.disabled = true;
        r.row.classList.add(hit ? 'right' : 'wrong');
        if (!hit) r.row.append(h('span', { class: 'fix' }, r.right));
      }
      const ok = hits === rows.length;
      check.remove();
      after.append(
        verdict(ok, ok ? null : `${hits} of ${rows.length} matched`),
        explainPanel(app, item, { open: !ok }),
        h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => done({ g: ok ? 2 : hits / rows.length >= 0.7 ? 1 : 0, ms }) }, 'Next')));
    },
  }, 'Check');
  return h('div', null, h('div', { class: 'stem' }, rich(item.prompt)), h('div', { class: 'match' }, rows.map((r) => r.row)), check, after);
}

const RENDER = { mcq, flashcard, cloze, order, match };

/** Render one study item. done({ g, ms, q?, x?, pick? }) is called once it has been answered and graded. */
export function mountItem(app, container, item, done) {
  const render = FREE_TYPES.includes(item.type) ? free : RENDER[item.type];
  const concept = app.content.concepts.get(item.concepts[0]);
  const section = app.content.sections.get(item.section);
  container.replaceChildren(
    h('div', { class: 'item-meta' }, h('span', { class: 'chip' }, TYPE_LABEL[item.type]), h('span', { class: 'muted' }, `${section.title} · ${concept.title}`)),
    render(app, item, done));
  container.querySelector('input[type=text], textarea')?.focus();
}

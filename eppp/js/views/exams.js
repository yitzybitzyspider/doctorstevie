import { CONFIG } from '../config.js';
import { h, rich, fmtDate, fmtDuration, pct } from '../util.js';
import { buildExam, scoreExam, unlockedSections, EXAM_KIND } from '../exam.js';
import { explainPanel } from '../renderers.js';

const LETTERS = 'ABCDEFGH';

function start(app, kind, scope) {
  const exam = buildExam(app, kind, scope);
  if (!exam.items.length) return alert('There are no multiple-choice questions for that selection yet.');
  app.store.update((s) => { s.activeExam = exam; });
  app.go('#/exam');
}

/** Exam hub: this week's exam, section exams and their unlock status, full mock, history. */
export function examsView(app) {
  const { content, store } = app;
  const stats = app.stats();
  const plan = app.plan();
  const open = unlockedSections(app);
  const mcqCount = [...content.items.values()].filter((i) => i.type === 'mcq').length;
  const active = store.state.activeExam;
  const next = plan.nextExam;

  const weekly = h('section', { class: 'card' },
    h('h2', null, 'Weekly exam'),
    h('p', null, next ? `Next one: ${fmtDate(next.date)}.` : 'No more weekly exams before exam day.'),
    h('p', { class: 'muted' }, open.length
      ? `Draws from the ${open.length} section${open.length === 1 ? '' : 's'} you have unlocked.`
      : 'No sections are unlocked yet, so it draws from whatever you have started.'),
    h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => start(app, 'weekly') }, 'Start weekly exam')));

  const full = h('section', { class: 'card' },
    h('h2', null, 'Full mock exam'),
    h('p', null, `Up to 225 questions at real pacing (${CONFIG.secondsPerQuestion} seconds each), weighted by content domain.`),
    h('p', { class: 'muted' }, `The bank currently holds ${mcqCount} multiple-choice question${mcqCount === 1 ? '' : 's'}.`),
    h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => start(app, 'full') }, 'Start full mock')));

  const sections = h('section', { class: 'card' },
    h('h2', null, 'Section exams'),
    h('p', { class: 'muted' }, `A section unlocks once you have studied ${Math.round(CONFIG.unlock.coverage * 100)}% of it with average mastery of ${CONFIG.unlock.mastery}% or more.`),
    content.chapters.map((ch) => h('div', null,
      h('p', { class: 'label' }, ch.number ? `Chapter ${ch.number}: ${ch.title}` : ch.title),
      ch.sections.map((sec) => {
        const s = stats.bySection.get(sec.id);
        return h('div', { class: 'rowlink' },
          h('span', { class: 'rowlink-title' }, sec.title),
          h('span', { class: `chip ${s.unlocked ? 'band-solid' : ''}` }, s.unlocked ? 'Unlocked' : `${Math.round(s.coverage * 100)}% studied`),
          h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => start(app, 'section', { section: sec.id }) }, s.unlocked ? 'Start' : 'Take anyway'));
      }))));

  const past = store.state.exams.slice().reverse();
  const history = h('section', { class: 'card' },
    h('h2', null, 'History'),
    past.length ? past.map((e) => h('a', { class: 'rowlink', href: `#/exam-report?id=${e.id}` },
      h('span', { class: 'rowlink-title' }, `${e.title} · ${fmtDate(e.t1)}`),
      h('span', { class: 'muted' }, `${e.correct}/${e.n}`),
      h('span', { class: 'num' }, `${pct(e.correct, e.n)}%`)))
      : h('p', { class: 'muted' }, 'No exams taken yet.'));

  return h('div', { class: 'stack' },
    h('h1', null, 'Exams'),
    active ? h('section', { class: 'card notice' },
      h('p', null, `You have an unfinished exam: ${active.title}.`),
      h('div', { class: 'row' },
        h('a', { class: 'btn btn-primary', href: '#/exam' }, 'Resume'),
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { if (confirm('Discard the unfinished exam?')) { store.update((s) => { s.activeExam = null; }); app.rerender(); } } }, 'Discard'))) : null,
    h('div', { class: 'grid2' }, weekly, full), sections, history);
}

/** Timed exam: no feedback until it is submitted. Survives a page reload. */
export function examRunView(app) {
  const { content, store } = app;
  const exam = store.state.activeExam;
  if (!exam) { app.go('#/exams'); return h('div'); }
  const save = () => store.update((s) => { s.activeExam = exam; });
  const deadline = exam.t0 + exam.seconds * 1000;

  const clock = h('span', { class: 'clock', role: 'timer' });
  const stage = h('section', { class: 'card item' });
  const grid = h('div', { class: 'qgrid' });
  const root = h('div', { class: 'stack narrow' },
    h('div', { class: 'session-head' }, h('strong', null, exam.title), clock,
      h('button', { class: 'btn', type: 'button', onclick: () => submit(false) }, 'Submit')),
    stage, grid);

  const timer = setInterval(() => {
    if (!root.isConnected) return clearInterval(timer);
    const left = (deadline - Date.now()) / 1000;
    clock.textContent = fmtDuration(left);
    clock.classList.toggle('low', left < 300);
    if (left <= 0) submit(true);
  }, 500);
  clock.textContent = fmtDuration((deadline - Date.now()) / 1000);

  function submit(timeUp) {
    const blank = exam.items.filter((r) => r.pick == null).length;
    if (!timeUp && !confirm(blank ? `${blank} question${blank === 1 ? ' is' : 's are'} unanswered. Submit anyway?` : 'Submit the exam?')) return;
    clearInterval(timer);
    const result = scoreExam(app, exam);
    const perItem = Math.round((result.t1 - result.t0) / Math.max(1, result.n));
    for (const row of result.items) {
      const item = content.items.get(row.i);
      if (item && row.pick != null) app.record(item, { g: row.ok ? 2 : 0, ms: perItem, pick: row.pick }, 'exam');
    }
    store.update((s) => { s.exams.push(result); s.activeExam = null; });
    app.go(`#/exam-report?id=${result.id}`);
  }

  function paint() {
    const row = exam.items[exam.pos];
    const item = content.items.get(row.i);
    stage.replaceChildren(
      h('div', { class: 'item-meta' },
        h('span', { class: 'chip' }, `Question ${exam.pos + 1} of ${exam.items.length}`),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: row.flag, onchange: (e) => { row.flag = e.target.checked; save(); paintGrid(); } }), ' Flag for review')),
      item.scenario ? h('div', { class: 'scenario' }, rich(item.scenario)) : null,
      h('div', { class: 'stem' }, rich(item.stem)),
      h('div', { class: 'choices' }, (row.o || item.choices.map((_, n) => n)).map((src, pos) => h('button', {
        class: `choice${row.pick === src ? ' picked' : ''}`, type: 'button',
        onclick: () => { row.pick = src; save(); paint(); },
      }, h('span', { class: 'letter' }, LETTERS[pos]), h('span', null, item.choices[src])))),
      h('div', { class: 'row end' },
        h('button', { class: 'btn', type: 'button', disabled: exam.pos === 0, onclick: () => { exam.pos -= 1; save(); paint(); } }, 'Back'),
        exam.pos < exam.items.length - 1
          ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { exam.pos += 1; save(); paint(); } }, 'Next')
          : h('button', { class: 'btn btn-primary', type: 'button', onclick: () => submit(false) }, 'Finish')));
    paintGrid();
    window.scrollTo({ top: 0 });
  }

  function paintGrid() {
    grid.replaceChildren(...exam.items.map((r, i) => h('button', {
      type: 'button', 'aria-label': `Go to question ${i + 1}`,
      class: `q${i === exam.pos ? ' here' : ''}${r.pick != null ? ' done' : ''}${r.flag ? ' flag' : ''}`,
      onclick: () => { exam.pos = i; save(); paint(); },
    }, i + 1)));
  }

  paint();
  return root;
}

/** Score report: overall, by section, and every miss with its explanation. */
export function examReportView(app, params) {
  const { content, store } = app;
  const exam = store.state.exams.find((e) => e.id === params.id);
  if (!exam) return h('div', { class: 'stack' }, h('p', null, 'That exam could not be found.'), h('a', { class: 'btn', href: '#/exams' }, 'Back to exams'));
  const missed = exam.items.filter((r) => !r.ok && content.items.has(r.i));

  return h('div', { class: 'stack narrow' },
    h('section', { class: 'card hero-card' },
      h('p', { class: 'eyebrow' }, `${EXAM_KIND[exam.kind]} · ${fmtDate(exam.t1)}`),
      h('h1', null, `${pct(exam.correct, exam.n)}%`),
      h('p', { class: 'muted' }, `${exam.correct} of ${exam.n} correct in ${fmtDuration((exam.t1 - exam.t0) / 1000)}.`),
      h('div', { class: 'row' },
        missed.length ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { app.launch = { items: missed.map((r) => r.i), title: 'Exam misses', mode: 'missed' }; app.go('#/study'); } }, `Drill the ${missed.length} I missed`) : null,
        h('a', { class: 'btn', href: '#/exams' }, 'Back to exams'))),
    h('section', { class: 'card' },
      h('h2', null, 'By section'),
      exam.sections.slice().sort((a, b) => a.ok / a.n - b.ok / b.n).map((s) => h('div', { class: 'rowlink' },
        h('span', { class: 'rowlink-title' }, content.sections.get(s.id)?.title || s.id),
        h('span', { class: 'muted' }, `${s.ok}/${s.n}`),
        h('span', { class: 'num' }, `${pct(s.ok, s.n)}%`)))),
    h('section', { class: 'card' },
      h('h2', null, missed.length ? 'What you missed' : 'Nothing missed'),
      missed.map((r) => {
        const item = content.items.get(r.i);
        return h('details', { class: 'miss' },
          h('summary', null, item.stem),
          item.scenario ? h('div', { class: 'scenario' }, rich(item.scenario)) : null,
          h('p', null, h('span', { class: 'label' }, 'Your answer '), r.pick == null ? 'Left blank' : item.choices[r.pick]),
          h('p', null, h('span', { class: 'label' }, 'Correct answer '), item.choices[item.answer]),
          explainPanel(app, item, { open: true }));
      })));
}

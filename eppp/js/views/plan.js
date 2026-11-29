import { h, fmtDate } from '../util.js';
import { EXAM_KIND } from '../exam.js';
import { signOut } from '../auth.js';

/** The calendar from this week to exam day. */
export function planView(app) {
  const { content } = app;
  const plan = app.plan();
  const short = { month: 'short', day: 'numeric' };
  const title = (id) => content.chapters.find((c) => c.id === id)?.title;

  return h('div', { class: 'stack' },
    h('h1', null, 'Study plan'),
    h('section', { class: 'card' },
      h('p', null, plan.daysLeft >= 0
        ? `Exam day is ${fmtDate(plan.examDay, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${plan.daysLeft} days from now.`
        : 'The exam date has passed. Set a new one in Settings.'),
      h('p', { class: 'muted' }, plan.dailyNew
        ? `To cover everything in time: about ${plan.dailyNew} new questions a day, plus whatever is due for review.`
        : 'Everything in the bank has been introduced. From here it is review and exams.'),
      h('p', { class: 'muted' }, 'This plan is recalculated from your results every time you open it.')),
    h('section', { class: 'card' },
      h('div', { class: 'plan' }, plan.weeks.map((w) => h('div', { class: `plan-week${w.current ? ' current' : ''}` },
        h('div', { class: 'plan-dates' },
          h('strong', null, `${fmtDate(w.start, short)} – ${fmtDate(w.end, short)}`),
          h('span', { class: `chip ${w.phase === 'review' ? 'band-building' : ''}` }, w.phase === 'review' ? 'Final review' : 'Learn')),
        h('div', null,
          h('p', null, w.phase === 'review' ? 'Mixed practice across everything, weakest areas first: ' : 'Focus: ', w.focus.map(title).filter(Boolean).join(', ') || 'all chapters'),
          w.exam ? h('p', { class: 'muted' }, `${EXAM_KIND[w.exam.kind]} on ${fmtDate(w.exam.date)}${w.examDone ? ' ✓ done' : ''}`) : null,
          w.hasExamDay ? h('p', null, h('strong', null, `Exam day: ${fmtDate(plan.examDay)}`)) : null))))),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/settings' }, 'Change exam date or pace')));
}

export function settingsView(app) {
  const { store, user } = app;
  const st = store.state.settings;
  const msg = h('p', { class: 'muted', role: 'status' });
  const set = (key, cast) => (e) => {
    const value = cast(e.target.value);
    if (value === '' || Number.isNaN(value)) return;
    store.update((s) => { s.settings[key] = value; });
    msg.textContent = 'Saved.';
  };
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const file = h('input', {
    type: 'file', accept: 'application/json', hidden: true,
    onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (!confirm('Importing replaces the progress on this device with the backup. Continue?')) return;
      try { store.importJSON(await f.text()); msg.textContent = 'Backup restored.'; app.rerender(); }
      catch (err) { msg.textContent = err.message; }
    },
  });

  return h('div', { class: 'stack narrow' },
    h('h1', null, 'Settings'),
    h('section', { class: 'card' },
      h('h2', null, 'Exam and pace'),
      h('label', { class: 'field', for: 'examDate' }, 'Exam date',
        h('input', { id: 'examDate', type: 'date', value: st.examDate, onchange: set('examDate', String) })),
      h('label', { class: 'field', for: 'examWeekday' }, 'Weekly exam day',
        h('select', { id: 'examWeekday', onchange: set('examWeekday', Number) }, days.map((d, i) => h('option', { value: i, selected: i === st.examWeekday }, d)))),
      h('label', { class: 'field', for: 'sessionSize' }, 'Questions per session',
        h('input', { id: 'sessionSize', type: 'number', min: 5, max: 100, value: st.sessionSize, onchange: set('sessionSize', (v) => Math.min(100, Math.max(5, parseInt(v, 10)))) })),
      h('label', { class: 'field', for: 'dailyNew' }, 'New questions per day (0 = set automatically from the exam date)',
        h('input', { id: 'dailyNew', type: 'number', min: 0, max: 200, value: st.dailyNew, onchange: set('dailyNew', (v) => Math.max(0, parseInt(v, 10))) })),
      msg),
    h('section', { class: 'card' },
      h('h2', null, 'Backup'),
      h('p', { class: 'muted' }, 'Progress is stored in this browser. Download a backup to keep a copy or to move it to another device.'),
      h('div', { class: 'row' },
        h('button', {
          class: 'btn', type: 'button',
          onclick: () => {
            const url = URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' }));
            const a = h('a', { href: url, download: `eppp-progress-${new Date().toISOString().slice(0, 10)}.json` });
            a.click();
            URL.revokeObjectURL(url);
          },
        }, 'Download backup'),
        h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, 'Restore from backup'), file)),
    h('section', { class: 'card' },
      h('h2', null, 'Account'),
      h('p', { class: 'muted' }, user.key === 'preview' ? 'Local preview (no sign-in).' : `Signed in${user.name ? ` as ${user.name}` : ''}.`),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: signOut }, 'Sign out'),
        h('button', {
          class: 'btn btn-danger', type: 'button',
          onclick: () => { if (confirm('Erase all progress on this device? This cannot be undone.')) { store.reset(); app.rerender(); } },
        }, 'Erase progress'))));
}

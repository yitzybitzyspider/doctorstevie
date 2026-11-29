import { initAuth } from './auth.js';
import { createStore } from './store.js';
import { loadContent } from './content.js';
import { computeStats } from './mastery.js';
import { schedule } from './srs.js';
import { buildPlan } from './plan.js';
import { h, clear, daysUntil } from './util.js';
import { todayView } from './views/today.js';
import { studyView, drillView } from './views/study.js';
import { examsView, examRunView, examReportView } from './views/exams.js';
import { progressView } from './views/progress.js';
import { libraryView } from './views/library.js';
import { planView, settingsView } from './views/plan.js';

const ROUTES = {
  today: todayView,
  study: studyView,
  drill: drillView,
  exams: examsView,
  exam: examRunView,
  'exam-report': examReportView,
  progress: progressView,
  library: libraryView,
  plan: planView,
  settings: settingsView,
};

const NAV = [['today', 'Today'], ['drill', 'Drill'], ['exams', 'Exams'], ['progress', 'Progress'], ['library', 'Library'], ['plan', 'Plan']];
const NAV_GROUP = { study: 'today', exam: 'exams', 'exam-report': 'exams', settings: 'plan' };

const root = document.getElementById('app');

initAuth(root, async (user) => {
  clear(root).append(h('p', { class: 'loading' }, 'Loading…'));
  let content;
  try {
    content = await loadContent();
  } catch (e) {
    clear(root).append(h('div', { class: 'gate' }, h('div', { class: 'gate-card' }, h('h1', null, 'Could not load the study guide'), h('p', { class: 'muted' }, e.message))));
    return;
  }
  const store = createStore(user.key);
  let cache = null;
  store.onChange(() => { cache = null; });

  const main = h('main', { id: 'main' });
  const nav = h('nav', { class: 'tabs', 'aria-label': 'Study guide' });

  const app = {
    user, content, store,
    launch: null,
    /** Derived numbers; recomputed only after progress changes. */
    stats() { return (cache ||= { stats: computeStats(store.state, content) }).stats; },
    plan() { cache ||= { stats: computeStats(store.state, content) }; return (cache.plan ||= buildPlan(app)); },
    daysLeft() { return daysUntil(store.state.settings.examDate); },
    /** Log an answer and reschedule the item. */
    record(item, result, mode) {
      const now = Date.now();
      store.update((s) => {
        const attempt = { t: now, i: item.id, g: result.g, ms: result.ms, m: mode };
        if (result.q) attempt.q = 1;
        if (result.x) attempt.x = result.x;
        s.attempts.push(attempt);
        s.cards[item.id] = schedule(s.cards[item.id], result.g, now, app.daysLeft());
      });
    },
    go(hash) { if (location.hash === hash) render(); else location.hash = hash; },
    rerender() { render(); },
  };

  function render() {
    const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
    const name = ROUTES[path] ? path : 'today';
    const params = Object.fromEntries(new URLSearchParams(query));
    const active = NAV_GROUP[name] || name;
    nav.replaceChildren(...NAV.map(([id, label]) => h('a', { href: `#/${id}`, class: id === active ? 'active' : null, 'aria-current': id === active ? 'page' : null }, label)));
    clear(main).append(ROUTES[name](app, params));
    window.scrollTo({ top: 0 });
  }

  clear(root).append(
    h('header', { class: 'topbar' },
      h('a', { class: 'brand', href: '#/today' }, 'EPPP Study Guide'),
      nav,
      h('a', { class: 'settings-link', href: '#/settings', 'aria-label': 'Settings' }, 'Settings')),
    main);
  window.addEventListener('hashchange', render);
  render();
});

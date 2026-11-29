import { h, fmtDate, pct } from '../util.js';
import { dailyCounts } from '../session.js';
import { EXAM_KIND } from '../exam.js';
import { BANDS } from '../mastery.js';

export function masteryBar(value, coverage) {
  return h('div', { class: 'bar', role: 'img', 'aria-label': `Mastery ${value} percent` },
    coverage != null ? h('span', { class: 'bar-cover', style: `width:${Math.round(coverage * 100)}%` }) : null,
    h('span', { class: 'bar-fill', style: `width:${value}%` }));
}

export function todayView(app) {
  const { content, user } = app;
  const stats = app.stats();
  const plan = app.plan();
  const counts = dailyCounts(app);
  const total = counts.due + counts.newLeft;
  const empty = content.items.size === 0;

  const hero = h('section', { class: 'card hero-card' },
    h('p', { class: 'eyebrow' }, plan.daysLeft > 0 ? `${plan.daysLeft} days to exam day` : plan.daysLeft === 0 ? 'Exam day' : 'Exam date has passed'),
    h('h1', null, user.name && user.name !== 'Preview' ? `Hi, ${user.name}` : 'Today'),
    empty
      ? h('p', { class: 'muted' }, 'The question bank is empty. Content will appear here as it is added.')
      : h('p', { class: 'muted' },
          total ? `${counts.due} to review · ${counts.newLeft} new` : 'You are caught up for today.',
          counts.weak ? ` · ${counts.weak} weak spot${counts.weak === 1 ? '' : 's'}` : ''),
    h('div', { class: 'row' },
      h('a', { class: 'btn btn-primary', href: total ? '#/study?mode=daily' : '#/study?mode=all' }, total ? 'Start today’s session' : 'Practice anyway'),
      counts.weak ? h('a', { class: 'btn', href: '#/study?mode=weak' }, 'Drill weak spots') : null));

  const tiles = h('section', { class: 'tiles' },
    tile(stats.today.n, 'answered today'),
    tile(`${stats.streak}`, stats.streak === 1 ? 'day streak' : 'day streak'),
    tile(stats.week.n ? `${pct(stats.week.ok, stats.week.n)}%` : '–', 'correct, last 7 days'),
    tile(`${pct(stats.itemsSeen, content.items.size)}%`, 'of the bank seen'));

  const week = plan.thisWeek;
  const exam = week?.exam;
  const examCard = h('section', { class: 'card' },
    h('h2', null, 'This week'),
    week ? h('p', null, week.phase === 'review' ? 'Final review: mixed practice and full mocks.' : 'Focus: ',
      week.phase === 'review' ? null : week.focus.map((id) => content.chapters.find((c) => c.id === id)?.title).filter(Boolean).join(', ') || 'all chapters') : null,
    exam
      ? h('p', { class: 'muted' }, week.examDone ? `${EXAM_KIND[exam.kind]} done.` : `${EXAM_KIND[exam.kind]} on ${fmtDate(exam.date)}.`)
      : h('p', { class: 'muted' }, 'No exam scheduled this week.'),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/exams' }, 'Exams'), h('a', { class: 'btn btn-quiet', href: '#/plan' }, 'Full plan')));

  const chapters = h('section', { class: 'card' },
    h('h2', null, 'Mastery by chapter'),
    content.chapters.length ? content.chapters.map((ch) => {
      const s = stats.byChapter.get(ch.id);
      return h('a', { class: 'rowlink', href: `#/progress?chapter=${ch.id}` },
        h('span', { class: 'rowlink-title' }, ch.number ? `${ch.number}. ${ch.title}` : ch.title),
        masteryBar(s.mastery, s.coverage),
        h('span', { class: 'num' }, `${s.mastery}%`));
    }) : h('p', { class: 'muted' }, 'No chapters yet.'),
    h('p', { class: 'legend' }, h('span', { class: 'key fill' }), 'mastery', h('span', { class: 'key cover' }), 'studied so far'));

  const weak = stats.weakest.slice(0, 5);
  const weakCard = h('section', { class: 'card' },
    h('h2', null, 'Needs the most work'),
    weak.length ? weak.map((w) => h('a', { class: 'rowlink', href: `#/library?concept=${encodeURIComponent(w.id)}` },
      h('span', { class: 'rowlink-title' }, content.concepts.get(w.id).title),
      h('span', { class: `chip band-${w.band}` }, BANDS[w.band]),
      h('span', { class: 'num' }, `${w.mastery}%`)))
      : h('p', { class: 'muted' }, 'Nothing flagged yet. Weak spots show up here once you have answered some questions.'));

  return h('div', { class: 'stack' }, hero, tiles, h('div', { class: 'grid2' }, examCard, weakCard), chapters);
}

function tile(value, label) {
  return h('div', { class: 'tile' }, h('span', { class: 'tile-num' }, value), h('span', { class: 'tile-label' }, label));
}

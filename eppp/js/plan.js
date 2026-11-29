import { DAY, startOfDay, parseDay, dayStr, clamp } from './util.js';

const FINAL_REVIEW_DAYS = 14;

/**
 * The study calendar from this week to exam day. It is recomputed from live
 * progress every time, so it rebalances itself as results come in.
 */
export function buildPlan(app, now = Date.now()) {
  const { content, store } = app;
  const { settings, exams } = store.state;
  const stats = app.stats();
  const today = startOfDay(now);
  const examDay = parseDay(settings.examDate);
  const daysLeft = Math.round((examDay - today) / DAY);
  const reviewStart = examDay - Math.min(FINAL_REVIEW_DAYS, Math.max(0, Math.floor(daysLeft / 3))) * DAY;
  const learningDays = Math.max(1, Math.round((reviewStart - today) / DAY));

  const unseenItems = content.items.size - stats.itemsSeen;
  const dailyNew = settings.dailyNew > 0
    ? settings.dailyNew
    : (unseenItems ? clamp(Math.ceil(unseenItems / learningDays), 5, 80) : 0);

  // Chapters still to be covered, in order, then the weakest ones for consolidation.
  const toCover = content.chapters.filter((ch) => stats.byChapter.get(ch.id).coverage < 0.8);
  const weakest = content.chapters.slice().sort((a, b) => stats.byChapter.get(a.id).mastery - stats.byChapter.get(b.id).mastery);

  const weekStart = today - ((new Date(today).getDay() + 6) % 7) * DAY; // Monday
  const weeks = [];
  for (let start = weekStart; start <= examDay; start += 7 * DAY) {
    const end = start + 6 * DAY;
    const phase = start >= reviewStart ? 'review' : 'learn';
    let examDate = start + ((settings.examWeekday + 6) % 7) * DAY;
    if (examDate < today || examDate >= examDay) examDate = null;
    weeks.push({
      start, end, phase, focus: [],
      current: today >= start && today <= end,
      hasExamDay: examDay >= start && examDay <= end,
      exam: examDate ? { date: examDate, kind: phase === 'review' ? 'full' : 'weekly' } : null,
      examDone: exams.some((e) => e.t1 >= start && e.t1 < end + DAY && (e.kind === 'weekly' || e.kind === 'full')),
    });
  }

  const learnWeeks = weeks.filter((w) => w.phase === 'learn');
  if (learnWeeks.length && toCover.length) {
    const per = Math.ceil(toCover.length / learnWeeks.length);
    learnWeeks.forEach((w, i) => { w.focus = toCover.slice(i * per, (i + 1) * per).map((c) => c.id); });
  }
  for (const w of weeks) {
    if (!w.focus.length) w.focus = weakest.slice(0, w.phase === 'review' ? 3 : 2).map((c) => c.id);
  }

  const thisWeek = weeks.find((w) => w.current) || null;
  return {
    examDay, daysLeft, dailyNew, weeks, thisWeek,
    examDayStr: dayStr(examDay),
    nextExam: weeks.find((w) => w.exam && !w.examDone)?.exam || null,
  };
}

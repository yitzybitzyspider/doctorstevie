import { DAY, startOfDay } from './util.js';

// Grades: 0 = missed, 1 = hard (or right by guessing), 2 = good, 3 = easy.
export const GRADE_LABEL = ['Missed it', 'Hard', 'Good', 'Easy'];

export function newCard() {
  return { due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, last: 0 };
}

/**
 * Spaced repetition step (SM-2 style). Intervals are capped at a third of the
 * days left so every item comes back at least a couple of times before the exam.
 */
export function schedule(card, grade, now, daysLeft) {
  const c = { ...(card || newCard()) };
  const cap = Math.max(1, Math.floor((daysLeft > 0 ? daysLeft : 30) / 3));

  if (grade === 0) {
    if (c.last) c.lapses += 1;
    c.reps = 0;
    c.ivl = 0;
    c.ease = Math.max(1.3, c.ease - 0.2);
    c.due = now + 10 * 60 * 1000;
  } else {
    let ivl;
    if (grade === 1) {
      ivl = c.reps === 0 ? 1 : c.ivl * 1.2;
      c.ease = Math.max(1.3, c.ease - 0.15);
    } else if (grade === 2) {
      ivl = c.reps === 0 ? 1 : c.reps === 1 ? 3 : c.ivl * c.ease;
    } else {
      ivl = c.reps === 0 ? 3 : c.ivl * c.ease * 1.3;
      c.ease = Math.min(3, c.ease + 0.15);
    }
    c.ivl = Math.min(cap, Math.max(1, Math.round(ivl)));
    c.reps += 1;
    c.due = startOfDay(now) + c.ivl * DAY;
  }
  c.last = now;
  return c;
}

export function isDue(card, now) {
  return !!card && card.due <= now;
}

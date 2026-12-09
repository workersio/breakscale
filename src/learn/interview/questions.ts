import { CHAT_APP } from './chatApp';
import { HOTEL_RESERVATION } from './hotelReservation';
import { MESSAGE_QUEUE } from './messageQueue';
import { NEWS_FEED } from './newsFeed';
import { NOTIFICATION_SYSTEM } from './notificationSystem';
import { PAYMENT_SYSTEM } from './paymentSystem';
import { RATE_LIMITER } from './rateLimiter';
import { SCALE_FROM_ZERO } from './scaleFromZero';
import type { Course, Question } from './types';
import { URL_SHORTENER } from './urlShortener';
import { VERIFY_CHARGED_TWICE } from './verifyChargedTwice';
import { VERIFY_EVERYONE_LATEST } from './verifyEveryoneLatest';
import { VERIFY_FIND_THE_BREAK } from './verifyFindTheBreak';
import { VERIFY_LOST_ON_THE_WAY_BACK } from './verifyLostOnTheWayBack';
import { VERIFY_PAUSE } from './verifyPause';
import { VERIFY_READ_YOUR_WRITE } from './verifyReadYourWrite';
import { VERIFY_SAVED_THEN_GONE } from './verifySavedThenGone';
import { VERIFY_SENT_TWICE } from './verifySentTwice';
import { VIDEO_STREAMING } from './videoStreaming';

/**
 * Every question that can be opened, in course order: the basics first, then
 * harder ideas. Any of them can be opened at any time.
 */
export const QUESTIONS: readonly Question[] = [
  SCALE_FROM_ZERO,
  URL_SHORTENER,
  RATE_LIMITER,
  NOTIFICATION_SYSTEM,
  NEWS_FEED,
  CHAT_APP,
  VIDEO_STREAMING,
  PAYMENT_SYSTEM,
  MESSAGE_QUEUE,
  HOTEL_RESERVATION,
  VERIFY_CHARGED_TWICE,
  VERIFY_LOST_ON_THE_WAY_BACK,
  VERIFY_SENT_TWICE,
  VERIFY_PAUSE,
  VERIFY_SAVED_THEN_GONE,
  VERIFY_READ_YOUR_WRITE,
  VERIFY_EVERYONE_LATEST,
  VERIFY_FIND_THE_BREAK,
];

/** What the picker says about each course. */
export const COURSES: readonly {
  readonly id: Course;
  readonly title: string;
  readonly blurb: string;
}[] = [
  {
    id: 'design',
    title: 'Learn system design',
    blurb: 'The questions go from basics to harder ideas. Any of them can be opened.',
  },
  {
    id: 'verify',
    title: 'Learn verification',
    blurb:
      'Break a design on purpose and see the bugs tests miss. Any of them can be opened.',
  },
];

export function courseOf(q: Question): Course {
  return q.course ?? 'design';
}

/** The questions of one course, in QUESTIONS order. */
export function questionsIn(
  course: Course,
  list: readonly Question[] = QUESTIONS,
): readonly Question[] {
  return list.filter((q) => courseOf(q) === course);
}

export function questionById(id: string | null | undefined): Question | undefined {
  return id ? QUESTIONS.find((q) => q.id === id) : undefined;
}

/** The question after this one in its course, or undefined after the last. */
export function questionAfter(id: string): Question | undefined {
  const q = questionById(id);
  if (!q) return undefined;
  const same = questionsIn(courseOf(q));
  return same[same.findIndex((x) => x.id === id) + 1];
}

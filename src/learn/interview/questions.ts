import type { Question, UpcomingQuestion } from './types';
import { URL_SHORTENER } from './urlShortener';

/** Every question that can be opened. */
export const QUESTIONS: readonly Question[] = [URL_SHORTENER];

/** Questions on their way, shown as "coming soon" and never clickable. */
export const UPCOMING: readonly UpcomingQuestion[] = [
  { id: 'rate-limiter', name: 'Design a rate limiter' },
  { id: 'chat-app', name: 'Design a chat app' },
];

export function questionById(id: string | null | undefined): Question | undefined {
  return id ? QUESTIONS.find((q) => q.id === id) : undefined;
}

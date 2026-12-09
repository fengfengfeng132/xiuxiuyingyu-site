import { describe, expect, it } from 'vitest';
import { DAILY_LEARNING_QUESTION_ID_BASE } from '../src/data/dailyLearningQuestions';
import { dictationWords, textbookReviewWords } from '../src/data/dictationWords';
import { questionBank } from '../src/data/loadQuestionBank';
import { getDailyReviewQuestions, getDailyReviewWords } from '../src/lib/dailyReview';
import { getSavedPracticeQuestionIds } from '../src/lib/practiceSession';
import type { StudySession } from '../src/types/schema';

describe('daily textbook review', () => {
  it('keeps the new lesson every day and covers the old textbook pool once per twelve days, even across New Year', () => {
    const pool = new Set(textbookReviewWords.map((word) => word.id));
    expect(pool.size).toBe(60);
    expect(dictationWords).toHaveLength(10);
    for (let start = 20; start <= 31; start += 1) {
      const seen = new Set<number>();
      for (let day = start; day < start + 12; day += 1) {
        const date = new Date(2026, 11, day);
        const words = getDailyReviewWords(date);
        expect(words.slice(0, 10)).toEqual(dictationWords);
        expect(new Set(words.map((word) => word.word)).size).toBe(15);
        const oldWords = words.slice(10);
        expect(oldWords).toHaveLength(5);
        const units = oldWords.map((word) => word.sources?.[0].split(' · ')[0]);
        expect(units).toEqual(expect.arrayContaining(['Unit 1', 'Unit 2', 'Unit 3']));
        expect(getDailyReviewQuestions(date).map((question) => question.id))
          .toEqual(words.map((word) => DAILY_LEARNING_QUESTION_ID_BASE + word.id));
        oldWords.forEach((word) => seen.add(word.id));
      }
      expect(seen).toEqual(pool);
    }
  });

  it('keeps the selection and order until local midnight', () => {
    const today = getDailyReviewWords(new Date(2026, 11, 1, 0, 0, 0));
    expect(getDailyReviewWords(new Date(2026, 11, 1, 23, 59, 59))).toEqual(today);
    const tomorrow = getDailyReviewWords(new Date(2026, 11, 2, 0, 0, 0));
    expect(tomorrow.filter((word) => today.includes(word))).toEqual(dictationWords);
  });

  it('can restore an in-progress daily session from the previous pet lesson', () => {
    const scope = { mode: 'all', train: 'today10' } as const;
    const session: StudySession = {
      ...scope, id: 'older-round', startedAt: '2026-11-24T09:00:00+08:00', questionIds: [9311, 9301, 9313],
      currentQuestionIndex: 1, score: 1, accuracy: 1,
      answers: [{ questionId: 9311, isCorrect: true, selectedIndex: 0, answeredAt: '2026-11-24T09:01:00+08:00' }],
    };
    expect(getSavedPracticeQuestionIds(session, questionBank, scope)).toEqual([9311, 9301, 9313]);
    expect(getDailyReviewQuestions(new Date(2026, 11, 1)).map((q) => q.id)).not.toContain(9311);
  });
});

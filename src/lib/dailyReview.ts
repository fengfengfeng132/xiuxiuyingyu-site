import { DAILY_LEARNING_QUESTION_ID_BASE, dailyLearningQuestions } from '../data/dailyLearningQuestions';
import { dictationWords } from '../data/dictationWords';
import { getLocalDayNumber, getLocalDaySeed, PRACTICE_SESSION_QUESTION_COUNT } from './practiceUtils';
import { hashText, stableShuffle } from './stableOptions';

const wordsById = new Map(dictationWords.map((word) => [word.id, word]));
const questionsById = new Map(dailyLearningQuestions.map((question) => [question.id, question]));
const rotation = [...dictationWords]
  .sort((a, b) => hashText(a.word) - hashText(b.word) || a.id - b.id)
  .map((word) => word.id);
const dailyCount = Math.min(PRACTICE_SESSION_QUESTION_COUNT, rotation.length);
export const dailyReviewDescription = `今日 ${dailyCount} 词 · 共 ${rotation.length} 词`;

export function getDailyReviewWords(date = new Date()) {
  const dayNumber = getLocalDayNumber(date);
  const start = ((dayNumber * dailyCount) % rotation.length + rotation.length) % rotation.length;
  const ids = Array.from({ length: dailyCount }, (_, offset) => rotation[(start + offset) % rotation.length]);
  return stableShuffle(ids, getLocalDaySeed(date)).map((id) => wordsById.get(id)!);
}

export function getDailyReviewQuestions(date: Date) {
  return getDailyReviewWords(date).map((word) => {
    const question = questionsById.get(DAILY_LEARNING_QUESTION_ID_BASE + word.id);
    if (!question) throw new Error(`复习词缺少对应的练习题：${word.word}`);
    return question;
  });
}

import { archivedLearningQuestions, DAILY_LEARNING_QUESTION_ID_BASE, dailyLearningQuestions } from '../data/dailyLearningQuestions';
import { dictationWords, textbookReviewWords } from '../data/dictationWords';
import { getLocalDayNumber, getLocalDaySeed } from './practiceUtils';
import { stableShuffle } from './stableOptions';

const DAILY_OLD_WORDS = 5;
const newSpellings = new Set(dictationWords.map((word) => word.word));
const reviewPool = textbookReviewWords.filter((word) => !newSpellings.has(word.word));
const questionsById = new Map([...archivedLearningQuestions, ...dailyLearningQuestions].map((question) => [question.id, question]));
const reviewCount = Math.min(DAILY_OLD_WORDS, reviewPool.length);
export const dailyReviewDescription = `新词 ${dictationWords.length} 个 · 复习 ${reviewCount} 个`;

// Distribute consecutive textbook entries across days so each group draws from different units.
const groups = Array.from({ length: Math.ceil(reviewPool.length / DAILY_OLD_WORDS) }, (): number[] => []);
reviewPool.forEach((_, index) => groups[index % groups.length].push(index));
const rotation = groups.flat();

export function getDailyReviewWords(date = new Date()) {
  if (!reviewCount) return [...dictationWords];
  const dayNumber = getLocalDayNumber(date);
  const start = ((dayNumber * reviewCount) % rotation.length + rotation.length) % rotation.length;
  const indices = Array.from({ length: reviewCount }, (_, offset) => rotation[(start + offset) % rotation.length]);
  const oldWords = stableShuffle(indices, getLocalDaySeed(date)).map((index) => reviewPool[index]);
  return [...dictationWords, ...oldWords];
}

export function getDailyReviewQuestions(date: Date) {
  return getDailyReviewWords(date).map((word) => {
    const question = questionsById.get(DAILY_LEARNING_QUESTION_ID_BASE + word.id);
    if (!question) throw new Error(`复习词缺少对应的练习题：${word.word}`);
    return question;
  });
}

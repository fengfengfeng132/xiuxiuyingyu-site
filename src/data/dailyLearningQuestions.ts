import type { Question } from '../types/schema';
import { archivedDictationWords, dictationWords, vocabularyWords, type DictationWord } from './dictationWords';

export const DAILY_LEARNING_QUESTION_ID_BASE = 9000;
const WORD_LESSON_ID_BLOCK_SIZE = 100;

function buildOptions(words: DictationWord[], wordIndex: number): { options: string[]; answerIndex: number } {
  const word = words[wordIndex];
  const distractors: string[] = [];

  for (let offset = 1; offset < words.length && distractors.length < 3; offset += 1) {
    const candidate = words[(wordIndex + offset) % words.length].meaning;
    if (candidate !== word.meaning && !distractors.includes(candidate)) {
      distractors.push(candidate);
    }
  }

  if (distractors.length < 3) {
    throw new Error(`Word lesson needs at least four distinct meanings: ${word.word}`);
  }

  const answerIndex = wordIndex % 4;
  const options = [...distractors];
  options.splice(answerIndex, 0, word.meaning);
  return { options, answerIndex };
}

// Saved answers reference positions in the original lesson, including words now outside the review pool.
function indexLessonChoices(words: DictationWord[]) {
  const lessons = new Map<number, DictationWord[]>();
  [...words].sort((a, b) => a.id - b.id).forEach((word) => {
    const lessonId = Math.floor(word.id / WORD_LESSON_ID_BLOCK_SIZE);
    lessons.set(lessonId, [...(lessons.get(lessonId) ?? []), word]);
  });

  return new Map([...lessons.values()].flatMap((lesson) =>
    lesson.map((word, index) => [word.id, buildOptions(lesson, index)] as const)));
}

const lessonChoices = indexLessonChoices(vocabularyWords);

function buildLearningQuestions(words: DictationWord[], ...lessonTags: string[]): Question[] {
  return words.map((word): Question => {
    const choices = lessonChoices.get(word.id);
    if (!choices) throw new Error(`Missing original lesson choices for word ${word.id}`);
    const labeledWord = word.grammarLabel ? `${word.word}（${word.grammarLabel}）` : word.word;

    return {
      id: DAILY_LEARNING_QUESTION_ID_BASE + word.id,
      level: 'L2',
      unit: 99,
      type: 'single_choice',
      prompt: word.word,
      stem: `选择与 "${labeledWord}" 对应的中文意思`,
      ...choices,
      explanation: `${word.word} ${word.meaning}${word.grammarLabel ? `（${word.grammarLabel}）` : ''}`,
      tags: ['vocab', ...lessonTags, 'user-custom', 'vocab-qa', ...(word.grammarLabel ? ['past-tense'] : [])],
      audioText: word.word,
      audioKey: word.audioKey,
      phonetic: word.phonetic,
      grammarLabel: word.grammarLabel,
      examples: word.examples,
      partOfSpeech: word.partOfSpeech,
      sources: word.sources,
    };
  });
}

export const dailyLearningQuestions = buildLearningQuestions(dictationWords, 'daily-dictation', 'textbook-review');
export const archivedLearningQuestions = buildLearningQuestions(archivedDictationWords, 'archived-dictation');

import { describe, expect, it } from 'vitest';
import { archivedLearningQuestions, dailyLearningQuestions } from '../src/data/dailyLearningQuestions';
import { archivedDictationWords, dictationWords, textbookReviewWords, vocabularyWords } from '../src/data/dictationWords';
import { parseQuestionBank } from '../src/schema/questionBankSchema';

const unit1PartASentences = [
  'He cries when he is sad.', 'He drives to work.', 'The dog looks funny.',
  'She hopes the sun comes out.', 'Jan laughs a lot.', 'Mary is very nice.',
  'She always smiles.', 'My uncle is very strong.', 'The student has many books.',
  'The young girl loves her grandma.',
];

const unit1PartBSentences = [
  'The red apple is big.', 'The boy is ten years old.', 'The child plays in the sand.',
  'She has a cat.', 'The music is too loud.', 'We read a story at bedtime.',
  'He can swim.', 'What day is it today?', 'They watch a movie.', 'She always worries before a test.',
];

const unit2PartASentences = [
  'She is able to swim.', 'She cries when she is alone.', 'The boy watches the animal.',
  'The child wants to become a teacher.', 'Dad calls my name.', 'He catches the ball.',
  'The farm is in the country.', 'The monkey is in the tree.', 'The laptop is thin.',
  'A story has many words.',
];

const unit3PartASentences = [
  'My email address is fun54@yoohoo.com.',
  'He cleans his car in the afternoon.',
  'Please come with me.',
  'Their home has three bedrooms.',
  'She often writes funny letters to her family.',
  'She eats a sandwich for lunch every day.',
  'My parents make good pies.',
  'We need water to live.',
  'There are a lot of people here.',
  'The man starts to run.',
];

const archivedTextbookSentences = [
  'The baby cries a lot.',
  'She cleans the floor.',
  'The students eat lunch.',
  'They eat together.',
  'She enjoys art class.',
  'My family is big.',
  'She eats fruit every day.',
  'They jump into the water.',
  'There are many kinds of apples.',
  'The man laughs at the funny story.',
  'Their parents are nice.',
  'Elliot is a little elephant.',
  'He sees some tortoises.',
  'Elliot is sad.',
  'Elliot is lonely.',
  'The zebras are scared and they run away.',
  'They play together.',
  'They sleep in the bedroom.',
];

const unit3PartBSentences = [
  'Dad cooks dinner for us.',
  'Which day do you have art class?',
  'What kind of juice do you want to drink?',
  'The boy stands at the front of the classroom.',
  'Nick does a great job on tests!',
  'We are able to play soccer after school today.',
  'He sees the baby smile.',
  'I send about ten emails a day.',
  'Betty has a small dog.',
  'What time is it now?',
];

const unit4PartASentences = [
  'He needs to write the letter again.',
  'The fruit is bad.',
  'She buys a small gift.',
  'Some people cry at the end of a movie.',
  'He finds his lunch in the bag.',
  'He plays baseball with his friends in the afternoon.',
  'Please say your address again.',
  'The teacher speaks to the student.',
  'She likes to eat sweet snacks.',
  'Is it true that you have a monkey?',
];

describe('textbook lesson examples', () => {
  it.each([
    ['Unit 1 · Part A', unit1PartASentences],
    ['Unit 1 · Part B', unit1PartBSentences],
    ['Unit 2 · Part A', unit2PartASentences],
    ['Unit 3 · Part A', unit3PartASentences],
    ['Unit 4 · Part A', unit4PartASentences],
  ] as const)('keeps the ten printed examples and audio keys for %s', (source, sentences) => {
    const words = vocabularyWords.filter((word) => word.sources?.includes(source));
    expect(words.map((word) => word.examples?.[0].text)).toEqual(sentences);
    expect(words.map((word) => word.examples?.[0].audioKey)).toEqual(words.map((word) => `${word.word}-1`));
  });

  it('matches each Unit 3 Part B word to the printed example', () => {
    const partBWords = textbookReviewWords.filter((word) => word.sources?.includes('Unit 3 · Part B'));
    expect(partBWords.map((word) => word.examples?.filter((example) => example.source === 'Unit 3 · Part B')
      .map((example) => example.text))).toEqual(unit3PartBSentences.map((text) => [text]));
  });

  it('keeps the pet passage sentences with their words and identifies the two supplemental examples', () => {
    const petWords = vocabularyWords.filter((word) => word.sources?.includes('宠物词汇'));
    const passageExamples = Object.fromEntries(petWords.map((word) => [word.word,
      word.examples?.filter((example) => example.source === '宠物词汇').map((example) => example.text),
    ]));
    expect(passageExamples).toEqual({
      play: ['We play together.'], small: ['Her kitten is small.'], hamster: [],
      goldfish: ['Those are his goldfish.'], bird: ['He has a bird.'], rabbit: [],
      lizard: ['Look at her lizard!'], kitten: ['That’s her kitten.', 'Her kitten is small.'],
    });
    const supplementalExamples = petWords.flatMap((word) => (word.examples ?? [])
      .filter((example) => example.source === '补充例句').map((example) => [word.word, example.text]));
    expect(supplementalExamples).toEqual([
      ['hamster', 'My hamster runs on its wheel.'], ['rabbit', 'My rabbit has long ears.'],
    ]);
    const small = petWords.find((word) => word.word === 'small')?.examples?.[1];
    expect(small).toMatchObject({ text: 'Her kitten is small.', audioKey: 'kitten-2' });
    expect(petWords.find((word) => word.word === 'kitten')?.examples?.[1]).toEqual(small);
  });

  it('keeps both lessons of play on their own sentence recordings', () => {
    const oldPlay = archivedDictationWords.find((word) => word.id === 116);
    const newPlay = textbookReviewWords.find((word) => word.id === 306);
    expect(oldPlay?.audioKey).toBe('play');
    expect(newPlay?.audioKey).toBe('play');
    expect(oldPlay?.examples?.map((example) => example.audioKey)).toEqual(['play-1']);
    expect(newPlay?.examples?.map((example) => example.audioKey)).toEqual(['play-2', 'play-3']);
  });

  it('preserves the previous eighteen textbook sentences in Unit 2, including both examples of eat', () => {
    const previousLesson = vocabularyWords.filter((word) => word.id >= 101 && word.id <= 117)
      .sort((a, b) => a.id - b.id);
    expect(previousLesson).toHaveLength(17);
    expect(previousLesson.flatMap((word) => word.examples ?? []).map((example) => example.text)).toEqual(archivedTextbookSentences);
    expect(previousLesson.filter((word) => word.word === 'eat')).toHaveLength(1);
    expect(previousLesson.find((word) => word.word === 'eat')?.sources).toEqual(['Unit 2 · Part B', 'Unit 2']);
    expect(previousLesson.find((word) => word.word === 'eat')?.examples).toHaveLength(2);
  });

  it('provides bilingual examples and the textbook part of speech for new and review words', () => {
    [...textbookReviewWords, ...dictationWords].forEach((word, index) => {
      expect(word.examples?.length, word.word).toBeGreaterThan(0);
      const page = `Unit ${Math.floor(index / 20) + 1} · Part ${index % 20 < 10 ? 'A' : 'B'}`;
      expect(word.examples?.[0].source, word.word).toBe(page);
      expect(['n.', 'v.', 'adj.', 'adv.']).toContain(word.partOfSpeech);
      word.examples?.forEach((example) => {
        expect(example.translation, example.text).toMatch(/[\u4e00-\u9fff]/u);
        expect(example.audioKey).toMatch(/^[a-z]+-[1-9]\d*$/u);
        expect([...(word.sources ?? []), '补充例句']).toContain(example.source);
      });
    });
    expect(dictationWords.map((word) => word.partOfSpeech)).toEqual([
      'adv.', 'adj.', 'v.', 'n.', 'v.', 'n.', 'v.', 'v.', 'adj.', 'adj.',
    ]);
    expect(textbookReviewWords.find((word) => word.word === 'front')?.partOfSpeech).toBe('n.');
    expect(textbookReviewWords.find((word) => word.word === 'today')?.partOfSpeech).toBe('adv.');
    expect(textbookReviewWords.find((word) => word.word === 'cook')?.phonetic).toBe('/kʊk/');
  });

  it('shares each sentence, translation and audio key with regular learning', () => {
    [...archivedLearningQuestions, ...dailyLearningQuestions].forEach((question, index) => {
      const word = vocabularyWords[index];
      expect(question.examples).toEqual(word.examples);
      expect(question.partOfSpeech).toBe(word.partOfSpeech);
      expect(question.sources).toEqual(word.sources);
    });
  });

  it('preserves valid example metadata when parsing a question bank', () => {
    const question = dailyLearningQuestions[0];
    expect(parseQuestionBank([question])).toEqual([question]);
  });

  it('rejects malformed example metadata at the question-bank boundary', () => {
    const question = dailyLearningQuestions[0];
    expect(parseQuestionBank([{ ...question, examples: [{ text: 'Hello.' }] }])).toEqual([]);
    expect(parseQuestionBank([{ ...question, sources: [123] }])).toEqual([]);
    expect(parseQuestionBank([{ ...question, partOfSpeech: 123 }])).toEqual([]);
  });
});

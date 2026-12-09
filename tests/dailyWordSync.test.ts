import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { archivedLearningQuestions, dailyLearningQuestions } from '../src/data/dailyLearningQuestions';
import { archivedDictationWords, dictationWords, textbookReviewWords, vocabularyWords } from '../src/data/dictationWords';
import { questionBank } from '../src/data/loadQuestionBank';
import { fetchLocalUsAudioUrl, fetchLocalUsSlowAudioUrl } from '../src/lib/phonetic';

const expectedWords = [
  'again', 'bad', 'buy', 'end', 'find', 'friend', 'say', 'speak', 'sweet', 'true',
];
const expectedMeanings = [
  '再次', '坏的', '买', '结尾', '找到', '朋友', '说出', '讲话', '甜的', '真的',
];
const expectedReviewWords = [
  'cry', 'drive', 'funny', 'hope', 'laugh', 'nice', 'smile', 'strong', 'student', 'young',
  'big', 'boy', 'child', 'have', 'loud', 'story', 'swim', 'today', 'watch', 'worry',
  'able', 'alone', 'animal', 'become', 'call', 'catch', 'country', 'monkey', 'thin', 'word',
  'baby', 'clean', 'eat', 'enjoy', 'family', 'fruit', 'jump', 'kind', 'man', 'parent',
  'address', 'afternoon', 'come', 'home', 'letter', 'lunch', 'make', 'need', 'people', 'start',
  'cook', 'day', 'drink', 'front', 'great', 'play', 'see', 'send', 'small', 'time',
];
const expectedReviewMeanings = [
  '哭', '开车', '有趣的', '希望', '笑', '友好的', '微笑', '强壮的', '学生', '年轻的',
  '大的', '男孩', '孩子', '有', '大声的', '故事', '游泳', '今天', '观看', '担心',
  '有能力的', '独自的', '动物', '成为', '呼喊', '接住', '乡下', '猴子', '薄的', '单词',
  '婴儿', '清理', '吃', '喜欢', '家庭', '水果', '跳', '种类', '男人', '父亲或母亲',
  '地址', '下午', '来', '家', '信', '午饭', '做', '需要', '人', '开始',
  '烹饪', '天', '喝', '前面', '很棒的', '玩耍', '看到', '发送', '小的', '时间',
];
const expectedArchivedWords = [
  'am', 'is', 'are', "isn't", "aren't",
  'elephant', 'tortoise', 'sad', 'lonely', 'scared', 'play', 'sleep',
  'hamster', 'goldfish', 'bird', 'rabbit', 'lizard', 'kitten',
  ...expectedReviewWords,
];
const expectedReviewIds = [6, 401, 501, 101, 201, 301].flatMap((first) =>
  Array.from({ length: 10 }, (_, offset) => first + offset));
const expectedArchivedIds = [
  1, 2, 3, 4, 5, 111, 112, 113, 114, 115, 116, 117, 311, 312, 313, 314, 315, 316,
  ...expectedReviewIds,
];
const expectedDailyIds = Array.from({ length: 10 }, (_, offset) => 601 + offset);
const expectedAudioKeys = new Set([...expectedArchivedWords, ...expectedWords]);

const testDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(testDir, '..');

function readAudioWordSet(relativeDir: string): string[] {
  return readdirSync(resolve(projectRoot, relativeDir))
    .filter((name) => name.endsWith('.wav'))
    .map((name) => name.replace(/\.wav$/u, ''))
    .sort();
}

function readAudioFileNameSet(relativeDir: string): Set<string> {
  return new Set(readdirSync(resolve(projectRoot, relativeDir)).filter((name) => name.endsWith('.wav')));
}

function audioFileNameFromUrl(url: string): string {
  return decodeURIComponent(url.split('/').at(-1) ?? '');
}

function readWavFormat(relativePath: string): { audioFormat: number; fmtSize: number } {
  const buffer = readFileSync(resolve(projectRoot, relativePath));
  let offset = 12;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);

    if (chunkId === 'fmt ') {
      return {
        audioFormat: buffer.readUInt16LE(offset + 8),
        fmtSize: chunkSize,
      };
    }

    offset += 8 + chunkSize + (chunkSize % 2);
  }

  throw new Error(`Missing fmt chunk: ${relativePath}`);
}

function readWavDurationSeconds(relativePath: string): number {
  const buffer = readFileSync(resolve(projectRoot, relativePath));
  const byteRate = buffer.readUInt32LE(28);
  const dataOffset = buffer.indexOf(Buffer.from('data'));

  if (dataOffset < 0 || byteRate === 0) throw new Error(`Invalid WAV file: ${relativePath}`);
  return buffer.readUInt32LE(dataOffset + 4) / byteRate;
}

describe('daily word sync', () => {
  it('keeps Unit 4 Part A separate from the six previous textbook pages', () => {
    expect(dictationWords.map((item) => item.word)).toEqual(expectedWords);
    expect(dictationWords.map((item) => item.meaning)).toEqual(expectedMeanings);
    expect(dictationWords.map((item) => item.id)).toEqual(expectedDailyIds);
    expect(textbookReviewWords.map((item) => item.word)).toEqual(expectedReviewWords);
    expect(textbookReviewWords.map((item) => item.meaning)).toEqual(expectedReviewMeanings);
    expect(textbookReviewWords.map((item) => item.id)).toEqual(expectedReviewIds);
  });

  it('reuses the same entries in daily learning questions', () => {
    expect(dailyLearningQuestions).toHaveLength(expectedWords.length);
    expect(dailyLearningQuestions.map((item) => item.prompt)).toEqual(expectedWords);
    expect(dailyLearningQuestions.map((item) => item.audioText)).toEqual(expectedWords);
    expect(dailyLearningQuestions.map((item) => item.audioKey ?? item.audioText)).toEqual(expectedWords);
  });

  it('keeps contraction spelling, spoken text and audio keys aligned', () => {
    ["isn't", "aren't"].forEach((word) => {
      const entry = archivedDictationWords.find((item) => item.word === word);
      expect(entry?.audioKey).toBe(word);
      expect(entry?.spokenText).toBe(word);
    });
  });

  it('gives every lesson question four distinct choices and the matching answer and audio', () => {
    [...archivedLearningQuestions, ...dailyLearningQuestions].forEach((question, index) => {
      const word = vocabularyWords[index];
      expect(new Set(question.options).size).toBe(4);
      expect(question.options[question.answerIndex]).toBe(word.meaning);
      expect(question.prompt).toBe(word.word);
      expect(question.audioText).toBe(word.word);
      expect(question.audioKey).toBe(word.audioKey);
      expect(question.phonetic).toBe(word.phonetic);
    });
  });

  it('keeps archive and review questions available under their own saved IDs', () => {
    expect(archivedDictationWords.map((word) => word.word)).toEqual(expectedArchivedWords);
    expect(archivedLearningQuestions.map((question) => question.id)).toEqual(
      expectedArchivedIds.map((id) => 9000 + id),
    );
    expect(dailyLearningQuestions.map((question) => question.id)).toEqual(
      expectedDailyIds.map((id) => 9000 + id),
    );
    dailyLearningQuestions.forEach((question) => {
      expect(question.tags).toContain('daily-dictation');
      expect(question.tags).not.toContain('textbook-review');
      expect(question.tags).not.toContain('archived-dictation');
    });
    archivedLearningQuestions.forEach((question) => {
      expect(question.tags).toContain('archived-dictation');
      expect(question.tags).not.toContain('daily-dictation');
    });
    for (const question of [...archivedLearningQuestions, ...dailyLearningQuestions]) {
      expect(questionBank.find((item) => item.id === question.id)).toEqual(question);
      const matchingIds = questionBank.filter((item) => item.prompt === question.prompt).map((item) => item.id);
      expect(matchingIds).toEqual(question.prompt === 'play' ? [9116, 9306] : [question.id]);
    }
    expect(new Set(questionBank.map((question) => question.id)).size).toBe(questionBank.length);
  });

  it('preserves the original lesson choices and answer positions after archiving', () => {
    expect(questionBank.find((question) => question.id === 9101)).toMatchObject({
      prompt: 'baby', options: ['婴儿', '清理', '吃', '喜欢'], answerIndex: 0,
    });
    expect(questionBank.find((question) => question.id === 9102)).toMatchObject({
      prompt: 'clean', options: ['吃', '清理', '喜欢', '家庭'], answerIndex: 1,
    });
    expect(questionBank.find((question) => question.id === 9117)).toMatchObject({
      prompt: 'sleep', options: ['睡觉', '婴儿', '清理', '吃'], answerIndex: 0,
    });
    expect(questionBank.find((question) => question.id === 9015)).toMatchObject({
      prompt: 'young', options: ['是（和 I 连用）', '是（用于单数）', '年轻的', '是（和 you 或复数连用）'], answerIndex: 2,
    });
    expect(questionBank.find((question) => question.id === 9210)).toMatchObject({
      prompt: 'start', options: ['地址', '开始', '下午', '来'], answerIndex: 1,
    });
    expect(questionBank.find((question) => question.id === 9310)).toMatchObject({
      prompt: 'time', options: ['仓鼠', '时间', '金鱼', '鸟'], answerIndex: 1,
    });
  });

  it('does not carry past-tense labels into the replacement lesson', () => {
    expect(dictationWords.some((item) => item.grammarLabel)).toBe(false);
    expect(dailyLearningQuestions.some((item) => item.grammarLabel)).toBe(false);
  });

  it('keeps normal and slow audio for both the current and archived word sets', () => {
    expect(readAudioWordSet('public/audio/words/us')).toEqual([...expectedAudioKeys].sort());
    expect(readAudioWordSet('public/audio/words/us-slow')).toEqual([...expectedAudioKeys].sort());
  });

  it('maps each current and archived word to local audio URLs that exist on disk', () => {
    const normalFileNames = readAudioFileNameSet('public/audio/words/us');
    const slowFileNames = readAudioFileNameSet('public/audio/words/us-slow');

    expectedAudioKeys.forEach((audioKey) => {
      const normalUrl = fetchLocalUsAudioUrl(audioKey);
      const slowUrl = fetchLocalUsSlowAudioUrl(audioKey);

      expect(normalUrl).toBeTruthy();
      expect(slowUrl).toBeTruthy();
      expect(normalFileNames.has(audioFileNameFromUrl(normalUrl ?? ''))).toBe(true);
      expect(slowFileNames.has(audioFileNameFromUrl(slowUrl ?? ''))).toBe(true);
    });
  });

  it('keeps daily word WAV headers in canonical PCM format for iPad Safari', () => {
    ['public/audio/words/us', 'public/audio/words/us-slow'].forEach((relativeDir) => {
      expectedAudioKeys.forEach((audioKey) => {
        const format = readWavFormat(`${relativeDir}/${audioKey}.wav`);

        expect(format.audioFormat).toBe(1);
        expect(format.fmtSize).toBe(16);
      });
    });
  });

  it('keeps every slow recording meaningfully longer than its normal recording', () => {
    expectedAudioKeys.forEach((audioKey) => {
      const normalSeconds = readWavDurationSeconds(`public/audio/words/us/${audioKey}.wav`);
      const slowSeconds = readWavDurationSeconds(`public/audio/words/us-slow/${audioKey}.wav`);

      expect(slowSeconds, audioKey).toBeGreaterThan(normalSeconds * 1.1);
    });
  });

  it('renders the past-tense label in dictation and daily learning', () => {
    const dictationPageSource = readFileSync(resolve(projectRoot, 'src/pages/DictationPage.tsx'), 'utf8');
    const practicePageSource = readFileSync(resolve(projectRoot, 'src/pages/PracticePage.tsx'), 'utf8');

    expect(dictationPageSource).toContain('currentStep.word.grammarLabel');
    expect(practicePageSource).toContain('question.grammarLabel');
  });
});

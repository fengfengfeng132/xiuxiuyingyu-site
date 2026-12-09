import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ExampleSentences } from '../components/ExampleSentences';
import { SpellingReview } from '../components/SpellingReview';
import { DAILY_LEARNING_QUESTION_ID_BASE } from '../data/dailyLearningQuestions';
import { dictationWords, type DictationWord } from '../data/dictationWords';
import { questionBank } from '../data/loadQuestionBank';
import {
  fetchUsPhonetic,
  getLocalSlowWordAudioFeedback,
  getLocalWordAudioFeedback,
  preloadLocalUsSlowWordAudio,
  playLocalUsWordAudio,
  playLocalUsSlowWordAudio,
  stopUsWordAudioPlayback,
} from '../lib/phonetic';
import {
  assessSpokenText,
  getSpeechRecognitionErrorMessage,
  isSpeechRecognitionSupported,
  recognizeSpeechOnce,
} from '../lib/speechAssessment';
import { loadState, saveState } from '../lib/storage';
import { playCorrectAnswerTone, playWrongAnswerTone, updateWrongBookForQuestion } from '../lib/studyFeedback';
import {
  getDictationHintText,
  getDictationWordCardTitle,
  shouldShowDictationMeaningLine,
  shouldShowDictationPhoneticLine,
} from '../lib/dictationDisplay';
import { createDictationHistoryEntry, summarizeWeeklyDictationHistory } from '../lib/dictationHistory';
import { summarizeWrongDictationAnswers, type DictationAnswerRecord } from '../lib/dictationSummary';
import { buildSpellingFeedback } from '../lib/spellingFeedback';
import { getStarCount } from '../lib/starRewards';
import { isRevealGuardActive, isSubmitEnter, revealAnswerActions } from '../lib/answerReview';
import { recordCompletedTraining } from '../lib/learningRecords';
import { getDailyReviewWords } from '../lib/dailyReview';

type DictationStep =
  | {
      id: string;
      type: 'study';
      word: DictationWord;
    }
  | {
      id: string;
      type: 'listenChoose';
      word: DictationWord;
      options: string[];
    }
  | {
      id: string;
      type: 'listenSpell';
      word: DictationWord;
      mask: string;
    };

type DictationAnswer = DictationAnswerRecord & { questionId: number };

function shuffleArray<T>(items: T[]): T[] {
  const next = [...items];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [next[index], next[swapIndex]] = [next[swapIndex], next[index]];
  }
  return next;
}

function buildMask(word: string): string {
  return word
    .split('')
    .map(() => '_')
    .join(' ');
}

function buildSteps(words: DictationWord[]): DictationStep[] {
  const meanings = [...new Set(words.map((item) => item.meaning))];

  const studySteps: DictationStep[] = words.map((word) => ({
    id: `study-${word.id}`,
    type: 'study',
    word,
  }));

  const listenChooseSteps: DictationStep[] = shuffleArray(words).map((word) => {
    const wrongMeanings = shuffleArray(meanings.filter((item) => item !== word.meaning)).slice(0, 3);
    return {
      id: `listen-choose-${word.id}`,
      type: 'listenChoose',
      word,
      options: shuffleArray([word.meaning, ...wrongMeanings]),
    };
  });

  const listenSpellSteps: DictationStep[] = shuffleArray(words).map((word) => ({
    id: `listen-spell-${word.id}`,
    type: 'listenSpell',
    word,
    mask: buildMask(word.word),
  }));

  return [...studySteps, ...listenChooseSteps, ...listenSpellSteps];
}

function getStageLabels(step: DictationStep) {
  if (step.type === 'listenChoose') return { chip: '辨义', title: '第 2 轮 · 听音辨义' };
  if (step.type === 'listenSpell') return { chip: '拼写', title: '第 3 轮 · 听音拼写' };
  return dictationWords.some((word) => word.id === step.word.id)
    ? { chip: '新词', title: '第 1 轮 · 学习新词' }
    : { chip: '复习', title: '第 1 轮 · 复习旧词' };
}

export function DictationPage() {
  const [steps, setSteps] = useState<DictationStep[]>(() => buildSteps(getDailyReviewWords()));
  const [stepIndex, setStepIndex] = useState(0);
  const [selectedMeaning, setSelectedMeaning] = useState<string | null>(null);
  const [spellingInput, setSpellingInput] = useState('');
  const [feedback, setFeedback] = useState('');
  const [audioMessage, setAudioMessage] = useState('');
  const [phonetic, setPhonetic] = useState('');
  const [revealedBySkip, setRevealedBySkip] = useState(false);
  const [spellingCopied, setSpellingCopied] = useState(false);
  const [answers, setAnswers] = useState<DictationAnswer[]>([]);
  const [speechChecking, setSpeechChecking] = useState(false);
  const [speechCheckMessage, setSpeechCheckMessage] = useState('');
  const [speechCheckPassed, setSpeechCheckPassed] = useState<boolean | null>(null);
  const [roundHistoryId, setRoundHistoryId] = useState(() => crypto.randomUUID());
  const [roundStartedAt, setRoundStartedAt] = useState(() => new Date().toISOString());
  const [roundCompletedAt, setRoundCompletedAt] = useState<string | null>(null);
  const autoPlayStepRef = useRef('');
  const autoPlayTimerRef = useRef<number | null>(null);
  const roundHistorySavedRef = useRef(false);
  const revealedAtRef = useRef(0);
  const actionBarRef = useRef<HTMLDivElement | null>(null);

  const currentStep = stepIndex < steps.length ? steps[stepIndex] : null;
  const speechRecognitionSupported = isSpeechRecognitionSupported();
  const roundWordCount = steps.filter((step) => step.type === 'study').length;
  const quizTotal = steps.length - roundWordCount;
  const isCompleted = currentStep === null;
  const starCount = getStarCount(loadState());

  const stopAudioPlayback = useCallback(() => {
    stopUsWordAudioPlayback();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const clearAutoPlayTimer = useCallback(() => {
    if (autoPlayTimerRef.current === null) return;
    window.clearTimeout(autoPlayTimerRef.current);
    autoPlayTimerRef.current = null;
  }, []);

  const playCurrentWord = useCallback(async (automatic = false) => {
    if (!currentStep) return;

    clearAutoPlayTimer();
    stopAudioPlayback();
    const playback = await playLocalUsWordAudio(currentStep.word.audioKey);
    if (playback.reason === 'stale') return;
    // Audio status has its own line: it must never lock the spelling box or replace the answer feedback.
    // Automatic playback refused by the browser is not a broken file, so it shows no error; the play button still works.
    const quiet = playback.ok || (automatic && playback.reason === 'blocked');
    setAudioMessage(quiet ? '' : getLocalWordAudioFeedback(playback));
  }, [clearAutoPlayTimer, currentStep, stopAudioPlayback]);

  const playSlowWord = useCallback(async () => {
    if (!currentStep) return;

    clearAutoPlayTimer();
    stopAudioPlayback();
    const playback = await playLocalUsSlowWordAudio(currentStep.word.audioKey);
    if (playback.reason === 'stale') return;
    setAudioMessage(playback.ok ? '' : getLocalSlowWordAudioFeedback(playback));
  }, [clearAutoPlayTimer, currentStep, stopAudioPlayback]);

  const runSpeechCheck = useCallback(async () => {
    if (!currentStep) return;

    if (!speechRecognitionSupported) {
      setSpeechCheckPassed(false);
      setSpeechCheckMessage('当前浏览器不支持语音识别。iPad 请使用 Safari，并确认已开启 Siri。');
      return;
    }

    stopAudioPlayback();
    setSpeechChecking(true);
    setSpeechCheckPassed(null);
    setSpeechCheckMessage('正在听你读，请开始说英文...');

    const attempt = await recognizeSpeechOnce('en-US', 8000);
    if (!attempt.ok) {
      setSpeechChecking(false);
      setSpeechCheckPassed(false);
      setSpeechCheckMessage(getSpeechRecognitionErrorMessage(attempt.error));
      return;
    }

    const assessment = assessSpokenText(currentStep.word.word, attempt.transcript);
    setSpeechChecking(false);
    setSpeechCheckPassed(assessment.passed);
    setSpeechCheckMessage(
      `识别到：${attempt.transcript}。匹配度 ${assessment.score}% · ${assessment.passed ? '判定通过' : '再读一次会更好。'}`,
    );
  }, [currentStep, speechRecognitionSupported, stopAudioPlayback]);

  const recordWrongWord = useCallback((word: DictationWord) => {
    const questionId = DAILY_LEARNING_QUESTION_ID_BASE + word.id;
    if (!questionBank.some((question) => question.id === questionId)) return;

    const now = new Date();
    const state = loadState();
    const feedbackState = updateWrongBookForQuestion(state.wrongBook, state.reviewTasks, questionId, now);
    state.wrongBook = feedbackState.wrongBook;
    state.reviewTasks = feedbackState.reviewTasks;
    saveState(state);
  }, []);

  useEffect(() => {
    if (!currentStep) return;

    if (currentStep.word.phonetic) return;

    let canceled = false;
    fetchUsPhonetic(currentStep.word.word).then((nextPhonetic) => {
      if (canceled) return;
      setPhonetic(nextPhonetic ?? '');
    });

    return () => {
      canceled = true;
    };
  }, [currentStep]);

  useEffect(() => {
    if (!currentStep) return;
    void preloadLocalUsSlowWordAudio(currentStep.word.audioKey);
  }, [currentStep]);

  useEffect(() => {
    if (!currentStep) return;

    const autoPlayKey = currentStep.id;
    if (autoPlayStepRef.current === autoPlayKey) return;
    autoPlayStepRef.current = autoPlayKey;

    clearAutoPlayTimer();
    autoPlayTimerRef.current = window.setTimeout(() => {
      autoPlayTimerRef.current = null;
      void playCurrentWord(true);
    }, 180);

    return () => {
      clearAutoPlayTimer();
    };
  }, [clearAutoPlayTimer, currentStep, playCurrentWord]);

  useEffect(() => {
    return () => {
      clearAutoPlayTimer();
      stopAudioPlayback();
    };
  }, [clearAutoPlayTimer, stopAudioPlayback]);

  useEffect(() => {
    const shownAnswer = currentStep ? answers.find((answer) => answer.stepId === currentStep.id) : undefined;
    if (!currentStep || !shownAnswer) return;
    // What must stay on screen: the verdict with the letter comparison after a wrong or skipped spelling,
    // otherwise the marked options or the typed word.
    const answerArea = currentStep.type === 'listenSpell' && !shownAnswer.isCorrect
      ? '.lesson-answer-feedback'
      : '.lesson-choice-grid, .lesson-spell-field';
    revealAnswerActions(actionBarRef.current, actionBarRef.current?.closest('main')?.querySelector(answerArea) ?? null);
  }, [answers, currentStep, spellingCopied]);

  useEffect(() => {
    if (!isCompleted || roundHistorySavedRef.current) return;

    const finishedAt = roundCompletedAt ?? new Date().toISOString();
    const state = loadState();
    const nextState = recordCompletedTraining(state, {
      source: 'dictation',
      id: roundHistoryId,
      title: '每日听写',
      train: 'dictation',
      mode: 'vocab',
      startedAt: roundStartedAt,
      finishedAt,
      questionTotal: quizTotal,
      answers: answers.map((answer) => ({
        questionId: answer.questionId,
        isCorrect: answer.isCorrect,
        answeredAt: answer.answeredAt ?? finishedAt,
        kind: answer.type === 'listenChoose' ? 'meaning' : 'spelling',
      })),
    });
    const nextHistoryEntry = createDictationHistoryEntry(answers, finishedAt, roundHistoryId);
    const existingHistory = nextState.dictationHistory.filter((item) => item.id !== nextHistoryEntry.id);
    saveState({ ...nextState, dictationHistory: [nextHistoryEntry, ...existingHistory].slice(0, 90) });
    roundHistorySavedRef.current = true;
  }, [answers, isCompleted, quizTotal, roundCompletedAt, roundHistoryId, roundStartedAt]);

  const resetStepUi = () => {
    clearAutoPlayTimer();
    stopAudioPlayback();
    setSelectedMeaning(null);
    setSpellingInput('');
    setFeedback('');
    setAudioMessage('');
    setPhonetic('');
    setRevealedBySkip(false);
    setSpellingCopied(false);
    setSpeechChecking(false);
    setSpeechCheckMessage('');
    setSpeechCheckPassed(null);
  };

  const moveNext = () => {
    if (stepIndex >= steps.length - 1 && roundCompletedAt === null) {
      setRoundCompletedAt(new Date().toISOString());
    }
    resetStepUi();
    setStepIndex((value) => value + 1);
  };

  const restartSession = () => {
    autoPlayStepRef.current = '';
    setRoundHistoryId(crypto.randomUUID());
    setRoundStartedAt(new Date().toISOString());
    setRoundCompletedAt(null);
    roundHistorySavedRef.current = false;
    resetStepUi();
    setAnswers([]);
    setStepIndex(0);
    setSteps(buildSteps(getDailyReviewWords()));
  };

  const submitStep = () => {
    if (!currentStep) return;

    if (currentStep.type === 'study') {
      moveNext();
      return;
    }

    if (hasSubmittedCurrentStep) {
      if (isRevealGuardActive(revealedAtRef.current)) return;
      moveNext();
      return;
    }

    if (currentStep.type === 'listenChoose') {
      if (!selectedMeaning) return;

      // The answer is revealed from here on and this button becomes "下一题".
      revealedAtRef.current = Date.now();
      const isCorrect = selectedMeaning === currentStep.word.meaning;
      setAnswers((previous) => [
        ...previous,
        {
          stepId: currentStep.id,
          questionId: DAILY_LEARNING_QUESTION_ID_BASE + currentStep.word.id,
          type: currentStep.type,
          word: currentStep.word.word,
          meaning: currentStep.word.meaning,
          userAnswer: selectedMeaning,
          correctAnswer: currentStep.word.meaning,
          isCorrect,
          answeredAt: new Date().toISOString(),
        },
      ]);
      if (!isCorrect) {
        recordWrongWord(currentStep.word);
        playWrongAnswerTone();
      } else {
        playCorrectAnswerTone();
      }
      setFeedback(isCorrect ? '答对了，继续下一题。' : `答错了，正确意思是“${currentStep.word.meaning}”。`);
      return;
    }

    if (spellingInput.trim().length === 0) return;

    revealedAtRef.current = Date.now();
    const trimmedInput = spellingInput.trim();
    const isCorrect = buildSpellingFeedback(trimmedInput, currentStep.word.word).isCorrect;

    setAnswers((previous) => [
      ...previous,
      {
        stepId: currentStep.id,
        questionId: DAILY_LEARNING_QUESTION_ID_BASE + currentStep.word.id,
        type: currentStep.type,
        word: currentStep.word.word,
        meaning: currentStep.word.meaning,
          userAnswer: trimmedInput,
          correctAnswer: currentStep.word.word,
          isCorrect,
          answeredAt: new Date().toISOString(),
        },
      ]);
    if (!isCorrect) {
      recordWrongWord(currentStep.word);
      playWrongAnswerTone();
    } else {
      playCorrectAnswerTone();
    }
    setFeedback(isCorrect ? '拼写正确，继续下一题。' : '拼错了。看看红色的地方，再照着正确单词打一遍。');
  };

  const skipStep = () => {
    if (!currentStep) return;

    if (currentStep.type === 'study') {
      moveNext();
      return;
    }

    if (hasSubmittedCurrentStep) {
      // Once the answer is on screen this button only works as "跳过" for the copy-typing step.
      if (needsSpellingCopy && !isRevealGuardActive(revealedAtRef.current)) moveNext();
      return;
    }

    const correctAnswer = currentStep.type === 'listenChoose' ? currentStep.word.meaning : currentStep.word.word;
    setAnswers((previous) => [
      ...previous,
      {
        stepId: currentStep.id,
        questionId: DAILY_LEARNING_QUESTION_ID_BASE + currentStep.word.id,
        type: currentStep.type,
        word: currentStep.word.word,
        meaning: currentStep.word.meaning,
        userAnswer: '不会',
        correctAnswer,
        isCorrect: false,
        answeredAt: new Date().toISOString(),
      },
    ]);
    recordWrongWord(currentStep.word);
    playWrongAnswerTone();
    // "不会" still counts as a wrong answer, but the child stays here and sees the answer before moving on.
    revealedAtRef.current = Date.now();
    setRevealedBySkip(true);
    // An option that was tapped but never submitted is not an answer, so only the right one stays marked.
    setSelectedMeaning(null);
    setFeedback(currentStep.type === 'listenChoose'
      ? `没关系，正确意思是“${currentStep.word.meaning}”。再听一听，记住它。`
      : '没关系，正确单词在下面。再听一听，照着打一遍。');
  };

  if (isCompleted) {
    const finishedAt = roundCompletedAt ?? new Date().toISOString();
    const correctCount = answers.filter((answer) => answer.isCorrect).length;
    const percent = Math.round((correctCount / Math.max(quizTotal, 1)) * 100);
    const wrongAnswers = answers.filter((answer) => !answer.isCorrect);
    const wrongWordSummary = summarizeWrongDictationAnswers(answers);
    const currentRoundHistory = createDictationHistoryEntry(answers, finishedAt, roundHistoryId);
    const savedHistory = loadState().dictationHistory;
    const combinedHistory = savedHistory.some((item) => item.id === currentRoundHistory.id)
      ? savedHistory
      : [currentRoundHistory, ...savedHistory];
    const weeklySummary = summarizeWeeklyDictationHistory(combinedHistory);

    return (
      <main className="page">
        <section className="page-hero page-hero-compact">
          <p className="page-eyebrow">每日听写</p>
          <h1>听写单词学习</h1>
          <p className="page-lead">这一轮已经完成，下面先看本轮结果，再决定要不要马上复练一遍。</p>
          <div className="badge-row">
            <span className="info-pill">本轮 {roundWordCount} 个词</span>
            <span className="info-pill">测验 {quizTotal} 题</span>
            <span className="info-pill">正确率 {percent}%</span>
          </div>
        </section>

        <Card className="card-tone-blue" title="本轮完成" subtitle={`已经完成这 ${roundWordCount} 个单词的学习、辨义和听写。`}>
          <div className="stats-grid">
            <div className="stat-card stat-card-white">
              <span className="stat-label">学习单词</span>
              <strong className="stat-value">{roundWordCount} 个</strong>
            </div>
            <div className="stat-card stat-card-white">
              <span className="stat-label">测验题数</span>
              <strong className="stat-value">{quizTotal} 题</strong>
            </div>
            <div className="stat-card stat-card-white">
              <span className="stat-label">答对</span>
              <strong className="stat-value">{correctCount} 题</strong>
            </div>
            <div className="stat-card stat-card-white">
              <span className="stat-label">正确率</span>
              <strong className="stat-value">{percent}%</strong>
            </div>
          </div>
        </Card>

        {wrongAnswers.length > 0 ? (
          <Card className="card-tone-coral" title="这几题还要再看一遍" subtitle="先听，再看意思，再重新拼写。">
            <div className="dictation-summary">
              {wrongWordSummary.map((answer) => (
                <div key={answer.word} className="dictation-summary-item">
                  <strong>{answer.word}</strong>
                  <span>中文：{answer.meaning}</span>
                  <span>本轮错了：{answer.wrongCount} 次</span>
                  {answer.meaningMistakes.map((mistake, index) => (
                    <div key={`${answer.word}-meaning-${index}`} className="dictation-summary-detail dictation-summary-detail-meaning">
                      <strong>意思错了：</strong>
                      <span>你选了“{mistake.userAnswer}”</span>
                      <span>正确是“{mistake.correctAnswer}”</span>
                    </div>
                  ))}
                  {answer.spellingMistakes.map((mistake, index) => (
                    <div key={`${answer.word}-spelling-${index}`} className="dictation-summary-detail dictation-summary-detail-spelling">
                      <strong>拼写错了：</strong>
                      <span>你写的是“{mistake.userAnswer}”</span>
                      <span>正确单词是“{mistake.correctAnswer}”</span>
                    </div>
                  ))}
                  <span>已加入错题本，建议优先复习。</span>
                </div>
              ))}
            </div>
          </Card>
        ) : (
          <Card className="card-tone-mint" title="表现很好" subtitle="这一轮没有做错，可以稍后再练一遍巩固记忆。">
            <p>这 {roundWordCount} 个词本轮全部答对了，稍后再复习巩固。</p>
          </Card>
        )}

        <Card className="card-tone-neutral" title="本周高频错词" subtitle="统计最近 7 天里，哪些词最容易错，主要错在哪一部分。">
          {weeklySummary.length === 0 ? (
            <p>最近 7 天还没有累计到错词统计，继续练习后会显示。</p>
          ) : (
            <div className="dictation-summary">
              {weeklySummary.map((item) => (
                <div key={`weekly-${item.word}`} className="dictation-summary-item">
                  <strong>{item.word}</strong>
                  <span>中文：{item.meaning}</span>
                  <span>本周错了：{item.totalWrongCount} 次</span>
                  <span>意思错了：{item.meaningWrongCount} 次</span>
                  <span>拼写错了：{item.spellingWrongCount} 次</span>
                  <span>
                    主要错在：
                    {item.primaryWeakness === 'meaning'
                      ? '意思'
                      : item.primaryWeakness === 'spelling'
                        ? '拼写'
                        : '意思和拼写'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="card-tone-yellow" title="继续练习">
          <div className="actions-stack">
            <Button fullWidth onClick={restartSession}>
              再来一轮听写
            </Button>
            <Link className="link-reset" to="/">
              <Button variant="secondary" fullWidth>
                返回首页
              </Button>
            </Link>
            <Link className="link-reset" to="/wrong">
              <Button variant="ghost" fullWidth>
                打开错题本
              </Button>
            </Link>
          </div>
        </Card>
      </main>
    );
  }

  const isStudyStep = currentStep.type === 'study';
  const stage = getStageLabels(currentStep);
  const isChooseStep = currentStep.type === 'listenChoose';
  const isSpellStep = currentStep.type === 'listenSpell';
  const currentAnswer = answers.find((answer) => answer.stepId === currentStep.id);
  const hasSubmittedCurrentStep = currentAnswer !== undefined;
  const showSpellingReview = isSpellStep && currentAnswer !== undefined && !currentAnswer.isCorrect;
  // After a wrong or skipped spelling the child copies the correct word once; "跳过" keeps nobody stuck.
  const needsSpellingCopy = showSpellingReview && !spellingCopied;
  const displayProgressCurrent = (stepIndex % roundWordCount) + 1;
  const displayProgressTotal = roundWordCount;
  const currentProgress = Math.round((displayProgressCurrent / displayProgressTotal) * 100);
  const meaningLine = `${currentStep.word.partOfSpeech ? `${currentStep.word.partOfSpeech} ` : '释义：'}${currentStep.word.meaning}`;
  const shouldShowMeaningLine = shouldShowDictationMeaningLine(currentStep.type, hasSubmittedCurrentStep);
  const shouldShowPhoneticLine = shouldShowDictationPhoneticLine(currentStep.type, hasSubmittedCurrentStep);
  // Once the card grows (examples, answer feedback, spelling review) the action bar follows the content instead of floating over it.
  const actionBarInFlow = shouldShowMeaningLine && (Boolean(currentStep.word.examples?.length) || hasSubmittedCurrentStep);
  const displayedPhonetic = currentStep.word.phonetic || phonetic;
  const wordCardTitle = getDictationWordCardTitle(currentStep.type, currentStep.word.word, hasSubmittedCurrentStep);
  const wordTitleStyle = {
    '--lesson-word-title-fit-length': Math.max(1, wordCardTitle.length),
  } as CSSProperties;
  const hintText = getDictationHintText(currentStep.type, currentStep.word, hasSubmittedCurrentStep);
  const primaryLabel = isStudyStep ? '我记住了' : hasSubmittedCurrentStep ? '下一题' : '提交';
  const speechCheckClassName = speechCheckPassed === null
    ? 'speech-check'
    : speechCheckPassed
      ? 'speech-check speech-check-pass'
      : 'speech-check speech-check-warn';
  const getChoiceOptionClassName = (option: string) => {
    const classes = ['lesson-choice-option'];

    if (selectedMeaning === option) {
      classes.push('lesson-choice-option-selected');
    }

    if (currentStep.type === 'listenChoose' && hasSubmittedCurrentStep) {
      if (option === currentStep.word.meaning) {
        classes.push('lesson-choice-option-correct');
      } else if (selectedMeaning === option) {
        classes.push('lesson-choice-option-wrong');
      }
    }

    return classes.join(' ');
  };

  return (
    <main className={`reference-page dictation-lesson-page${actionBarInFlow ? ' dictation-lesson-page-with-examples' : ''}`}>
      <img className="lesson-dog-image" src="/images/ui-ipad/dog.png" alt="" aria-hidden="true" />

      <header className="lesson-topbar">
        <Link className="lesson-back-button" to="/" aria-label="返回首页">
          ‹
        </Link>
        <strong>听写单词</strong>
        <Link className="lesson-star-badge" to="/stars" aria-label={`学习星星 ${starCount} 个，查看获得记录`}>
          {starCount}
        </Link>
      </header>

      <section className="lesson-progress-card" aria-label={`学习进度 ${displayProgressCurrent}/${displayProgressTotal}`}>
        <div>
          <span>{stage.title}</span>
          <strong>
            {displayProgressCurrent} / {displayProgressTotal}
          </strong>
        </div>
        <div className="lesson-progress-track">
          <span style={{ width: `${currentProgress}%` }} />
        </div>
      </section>

      <section className="lesson-word-card">
        <span className="lesson-new-chip">{stage.chip}</span>
        <p className="lesson-stage">{stage.title}</p>
        <h1 className={isSpellStep && !hasSubmittedCurrentStep ? 'lesson-spell-title' : undefined} style={wordTitleStyle}>
          {wordCardTitle}
        </h1>
        {currentStep.word.grammarLabel ? <p className="lesson-grammar-label">{currentStep.word.grammarLabel}</p> : null}
        {shouldShowPhoneticLine ? <p className="lesson-phonetic">{displayedPhonetic || '/.../'}</p> : null}
        {shouldShowMeaningLine ? <p className="lesson-meaning">{meaningLine}</p> : null}
        {shouldShowMeaningLine && currentStep.word.sources?.length ? (
          <p className="lesson-word-sources">{currentStep.word.sources.join(' · ')}</p>
        ) : null}

        <div className="lesson-audio-row" aria-label="播放控制">
          <button className="lesson-audio-button" type="button" onClick={() => void playCurrentWord()}>
            <span className="lesson-audio-icon lesson-audio-icon-play" aria-hidden="true" />
            <strong>播放发音</strong>
          </button>
          <button className="lesson-audio-button lesson-audio-button-slow" type="button" onClick={() => void playSlowWord()}>
            <img className="lesson-slow-icon-image" src="/images/ui-ipad/slow-turtle-icon.png" alt="" aria-hidden="true" />
            <strong>慢速播放</strong>
          </button>
        </div>
        {audioMessage ? <p className="feedback lesson-audio-message" role="status">{audioMessage}</p> : null}

        <button
          className="lesson-speech-button"
          type="button"
          onClick={() => void runSpeechCheck()}
          disabled={speechChecking || !speechRecognitionSupported}
        >
          {speechChecking ? '正在听你读...' : speechRecognitionSupported ? '跟读判定' : '当前浏览器不支持跟读'}
        </button>

        {isSpellStep ? (
          <label className="lesson-spell-field" htmlFor="dictation-spell-input">
            <span>点击输入你听到的单词</span>
            <input
              id="dictation-spell-input"
              value={spellingInput}
              onChange={(event) => setSpellingInput(event.target.value)}
              onKeyDown={(event) => {
                // The keyboard's return key submits, like the 提交 button; an empty box does nothing.
                if (isSubmitEnter(event)) submitStep();
              }}
              enterKeyHint="done"
              placeholder={currentStep.mask}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={hasSubmittedCurrentStep}
            />
          </label>
        ) : null}

        {isChooseStep ? (
          <div className="lesson-choice-grid">
            {currentStep.options.map((option) => (
              <button
                key={`${currentStep.id}-${option}`}
                className={getChoiceOptionClassName(option)}
                type="button"
                onClick={() => {
                  if (hasSubmittedCurrentStep) return;
                  setSelectedMeaning(option);
                }}
              >
                {option}
              </button>
            ))}
          </div>
        ) : null}

        {feedback ? <p className="feedback lesson-answer-feedback">{feedback}</p> : null}
        {showSpellingReview ? (
          <SpellingReview
            key={`spelling-review-${currentStep.id}`}
            className="lesson-spelling-feedback"
            inputId="dictation-copy-input"
            typed={revealedBySkip ? '' : spellingInput}
            answer={currentStep.word.word}
            nextLabel="下一题"
            focusOnMount
            onCopied={() => setSpellingCopied(true)}
            onNext={moveNext}
          />
        ) : null}

        <p className="lesson-hint">
          <strong>提示：</strong>
          {hintText}
        </p>
        <ExampleSentences
          key={currentStep.id}
          examples={currentStep.word.examples}
          revealed={shouldShowMeaningLine}
          beforePlay={clearAutoPlayTimer}
        />
        <img className="lesson-heart-image" src="/images/ui-ipad/heart-bubble.png" alt="" aria-hidden="true" />

        {speechCheckMessage ? <p className={speechCheckClassName}>{speechCheckMessage}</p> : null}
      </section>

      <div className="lesson-bottom-action" ref={actionBarRef}>
        <Button
          className="lesson-primary-action"
          onClick={submitStep}
          disabled={
            (isChooseStep && !selectedMeaning && !hasSubmittedCurrentStep) ||
            (isSpellStep && spellingInput.trim().length === 0 && !hasSubmittedCurrentStep) ||
            needsSpellingCopy
          }
        >
          {needsSpellingCopy ? '先打一遍' : `✓ ${primaryLabel}`}
        </Button>
        <button
          className="lesson-skip-action"
          type="button"
          onClick={skipStep}
          disabled={hasSubmittedCurrentStep && !needsSpellingCopy}
        >
          {needsSpellingCopy ? '跳过' : '不会'}
        </button>
      </div>
    </main>
  );
}


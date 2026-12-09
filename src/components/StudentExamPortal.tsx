import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BookOpen,
  Clock,
  FileText,
  Loader2,
  Lock,
  Maximize2,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useExamLockdown } from '../hooks/useExamLockdown';
import { TEXT_TYPE_MAP, TEXT_TYPES, type TextType } from '../shared/textTypes';
import type { EvaluationResult, ExamConfig, SubmissionRecord } from '../types/assessment';
import { RubricBreakdownView } from './RubricBreakdownView';
import { SchoolLogo } from './SchoolLogo';

interface StudentExamPortalProps {
  user: User;
  config: ExamConfig;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function StudentExamPortal({ user, config }: StudentExamPortalProps) {
  const [studentName, setStudentName] = useState(user.displayName || '');
  const [studentClass, setStudentClass] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [selectedType, setSelectedType] = useState<TextType>('Recount');
  const [promptTitle, setPromptTitle] = useState(config.defaultTopicPrompt || '');

  const [examPhase, setExamPhase] = useState<'setup' | 'writing' | 'submitting' | 'result'>('setup');
  const [essayText, setEssayText] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [latestResult, setLatestResult] = useState<SubmissionRecord | null>(null);
  const [pastSubmissions, setPastSubmissions] = useState<SubmissionRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<SubmissionRecord | null>(null);

  const essayTextRef = useRef(essayText);
  const elapsedRef = useRef(elapsedSeconds);
  const isSubmittingRef = useRef(false);

  essayTextRef.current = essayText;
  elapsedRef.current = elapsedSeconds;

  useEffect(() => {
    if (config.defaultTopicPrompt && !promptTitle) {
      setPromptTitle(config.defaultTopicPrompt);
    }
  }, [config.defaultTopicPrompt, promptTitle]);

  const loadMySubmissions = useCallback(async () => {
    setLoadingHistory(true);
    const path = 'submissions';
    try {
      const q = query(
        collection(db, path),
        where('studentUid', '==', user.uid),
        limit(50),
      );
      const snap = await getDocs(q);
      const rows: SubmissionRecord[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SubmissionRecord, 'id'>),
        }))
        .sort((a, b) => {
          const getMs = (val: SubmissionRecord['createdAt']) => {
            if (!val) return 0;
            if (val instanceof Date) return val.getTime();
            if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
              return (val as { toMillis: () => number }).toMillis();
            }
            return 0;
          };
          return getMs(b.createdAt) - getMs(a.createdAt);
        });
      setPastSubmissions(rows);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    } finally {
      setLoadingHistory(false);
    }
  }, [user.uid]);

  useEffect(() => {
    void loadMySubmissions();
  }, [loadMySubmissions]);

  const wordCount = useMemo(() => {
    return essayText.trim().split(/\s+/).filter(Boolean).length;
  }, [essayText]);

  const remainingSeconds = Math.max(0, config.durationMinutes * 60 - elapsedSeconds);

  const submitAssessment = useCallback(
    async (autoViolation: boolean, overrideCount?: number, overrideLog?: string[]) => {
      if (isSubmittingRef.current) return;
      const currentText = essayTextRef.current.trim();
      const currentWords = currentText.split(/\s+/).filter(Boolean).length;

      if (!autoViolation) {
        if (currentWords < config.minWords) {
          setSubmitError(
            `Please write at least ${config.minWords} words before submitting (currently ${currentWords} words).`,
          );
          return;
        }
        if (currentText.length < 20) {
          setSubmitError('Please write at least 20 characters before submitting.');
          return;
        }
      }

      isSubmittingRef.current = true;
      setSubmitError(null);
      setExamPhase('submitting');

      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen().catch(() => undefined);
        }

        const response = await fetch('/api/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            textType: selectedType,
            promptTitle: promptTitle.trim(),
            essayText: currentText,
            autoSubmittedDueToViolation: autoViolation,
          }),
        });

        const rawResponseText = await response.text();
        let data: (EvaluationResult & { error?: string }) | null = null;
        try {
          data = JSON.parse(rawResponseText) as EvaluationResult & { error?: string };
        } catch {
          throw new Error(
            response.ok
              ? 'Received an invalid response format from the grading server.'
              : `Grading endpoint error (HTTP ${response.status}). Please ensure the /api/evaluate route and GEMINI_API_KEY are configured on your server.`,
          );
        }

        if (!response.ok || !data) {
          throw new Error(data?.error || 'Failed to grade submission.');
        }

        const submissionId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const finalViolationCount = overrideCount ?? lockdown.violationCount;
        const finalViolationLog = (overrideLog ?? lockdown.violationLog).slice(0, 20);

        const recordPayload = {
          studentUid: user.uid,
          studentEmail: user.email || '',
          studentName: studentName.trim().slice(0, 100),
          studentClass: studentClass.trim().slice(0, 30),
          studentNumber: studentNumber.trim().slice(0, 30),
          textType: selectedType,
          promptTitle: promptTitle.trim().slice(0, 200),
          essayText: currentText.slice(0, 15000),
          wordCount: currentWords,
          durationSeconds: Math.min(14400, Math.max(0, elapsedRef.current)),
          violationCount: Math.min(100, Math.max(0, finalViolationCount)),
          violationLog: finalViolationLog,
          autoSubmittedDueToViolation: autoViolation,
          genericStructureScore: data.genericStructureScore,
          languageFunctionScore: data.languageFunctionScore,
          grammarScore: data.grammarScore,
          sentenceStructureScore: data.sentenceStructureScore,
          finalScore: data.finalScore,
          gradeLetter: data.gradeLetter,
          teacherFeedback: data.teacherFeedback.slice(0, 2400),
          structureAnalysis: data.structureAnalysis.slice(0, 1450),
          languageAnalysis: data.languageAnalysis.slice(0, 1450),
          grammarAnalysis: data.grammarAnalysis.slice(0, 1450),
          sentenceAnalysis: data.sentenceAnalysis.slice(0, 1450),
          status: 'submitted' as const,
          createdAt: serverTimestamp(),
        };

        const path = `submissions/${submissionId}`;
        try {
          await setDoc(doc(db, 'submissions', submissionId), recordPayload);
        } catch (fsErr) {
          handleFirestoreError(fsErr, OperationType.CREATE, path);
        }

        const savedRecord: SubmissionRecord = {
          ...recordPayload,
          id: submissionId,
          createdAt: new Date(),
        };

        setLatestResult(savedRecord);
        setExamPhase('result');
        void loadMySubmissions();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Submission failed.';
        setSubmitError(message);
        setExamPhase('writing');
      } finally {
        isSubmittingRef.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      config.minWords,
      loadMySubmissions,
      promptTitle,
      selectedType,
      studentClass,
      studentName,
      studentNumber,
      user.email,
      user.uid,
    ],
  );

  const handleMaxViolations = useCallback(
    (finalCount: number, finalLog: string[]) => {
      void submitAssessment(true, finalCount, finalLog);
    },
    [submitAssessment],
  );

  const lockdown = useExamLockdown({
    active: examPhase === 'writing',
    strictLockdown: config.strictLockdown,
    maxViolations: config.maxViolationsBeforeAutoSubmit,
    elapsedSeconds,
    onMaxViolationsReached: handleMaxViolations,
  });

  useEffect(() => {
    if (examPhase !== 'writing') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (next >= config.durationMinutes * 60) {
          window.clearInterval(timer);
          void submitAssessment(true);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [examPhase, config.durationMinutes, submitAssessment]);

  const handleStartExam = async () => {
    setFormError(null);
    if (studentName.trim().length < 2) {
      setFormError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (studentClass.trim().length < 1) {
      setFormError('Please enter your class / grade (e.g., 8A or 9B).');
      return;
    }
    if (promptTitle.trim().length < 2) {
      setFormError('Please enter or select a topic title for your text.');
      return;
    }

    lockdown.resetLockdown();
    setEssayText('');
    setElapsedSeconds(0);
    setSubmitError(null);
    setExamPhase('writing');

    if (config.strictLockdown) {
      await lockdown.requestFullscreenLock();
    }
  };

  const activeGenre = TEXT_TYPE_MAP[selectedType];

  if (selectedHistoryItem) {
    return (
      <RubricBreakdownView
        submission={selectedHistoryItem}
        onBack={() => setSelectedHistoryItem(null)}
        backLabel="Back to Student Portal"
      />
    );
  }

  if (examPhase === 'result' && latestResult) {
    return (
      <RubricBreakdownView
        submission={latestResult}
        onBack={() => {
          setLatestResult(null);
          setExamPhase('setup');
        }}
        backLabel="Return to Assessment Home"
      />
    );
  }

  if (examPhase === 'submitting') {
    return (
      <div className="fixed inset-0 z-50 bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-md w-full text-center space-y-4">
          <Loader2 className="w-8 h-8 text-blue-700 animate-spin mx-auto" />
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Evaluating Your {activeGenre.label}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Checking generic structure, language functions, grammar accuracy, and sentence structure, then saving your score securely.
          </p>
        </div>
      </div>
    );
  }

  if (examPhase === 'writing') {
    return (
      <div className="fixed inset-0 z-50 bg-slate-50 flex flex-col exam-lock-surface overflow-hidden">
        {/* Lockdown Top Bar */}
        <header className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex items-center justify-between gap-3 md:gap-4 shrink-0 w-full">
          <div className="flex items-center gap-2.5 flex-1 min-w-0 overflow-hidden">
            <Lock className="w-4 h-4 text-blue-700 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {config.title} — {activeGenre.label}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {studentName} · Class {studentClass}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 md:gap-4 shrink-0">
            <div className="hidden md:flex items-center gap-3 text-xs font-mono tabular-nums whitespace-nowrap">
              <span
                className={
                  wordCount >= config.minWords ? 'text-emerald-700 font-medium' : 'text-slate-600'
                }
              >
                {wordCount} / {config.minWords} words
              </span>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <span
                className={`inline-flex items-center gap-1 ${
                  lockdown.violationCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-600'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Violations: {lockdown.violationCount} / {config.maxViolationsBeforeAutoSubmit}
              </span>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  remainingSeconds <= 120 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {formatTimer(remainingSeconds)}
              </span>
            </div>

            {!lockdown.isFullscreen && config.strictLockdown && (
              <button
                type="button"
                onClick={() => void lockdown.requestFullscreenLock()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Fullscreen
              </button>
            )}

            <button
              type="button"
              onClick={() => void submitAssessment(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Submit Essay
            </button>
          </div>
        </header>

        {/* Blocked Action Feedback Banner */}
        {(lockdown.blockedActionNotice || submitError) && (
          <div className="bg-red-50 border-b border-red-200 px-6 py-2.5 flex items-center justify-center gap-2 text-xs font-medium text-red-800 shrink-0">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            <span>{submitError || lockdown.blockedActionNotice}</span>
          </div>
        )}

        {/* Main Editor Workspace */}
        <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
          <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start">
            {/* Writing Sheet */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 md:p-8 space-y-4">
              <div className="border-b border-slate-100 pb-4 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Topic / Title · {activeGenre.label}
                  </p>
                  <h2 className="font-display text-xl font-semibold text-slate-900 mt-0.5">
                    {promptTitle}
                  </h2>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums sm:hidden">
                  {formatTimer(remainingSeconds)}
                </span>
              </div>

              <textarea
                value={essayText}
                onChange={(e) => {
                  setEssayText(e.target.value);
                  if (submitError) setSubmitError(null);
                }}
                onBeforeInput={(e) => {
                  const nativeEvent = e.nativeEvent as InputEvent;
                  if (
                    nativeEvent.inputType === 'insertFromPaste' ||
                    nativeEvent.inputType === 'insertFromDrop'
                  ) {
                    e.preventDefault();
                    lockdown.showBlockedNotice('Pasting or dropping text is disabled during the assessment.');
                  }
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  lockdown.showBlockedNotice('Pasting text is disabled during the assessment.');
                }}
                onCopy={(e) => {
                  e.preventDefault();
                  lockdown.showBlockedNotice('Copying text is disabled during the assessment.');
                }}
                onCut={(e) => {
                  e.preventDefault();
                  lockdown.showBlockedNotice('Cutting text is disabled during the assessment.');
                }}
                onDrop={(e) => e.preventDefault()}
                onContextMenu={(e) => e.preventDefault()}
                spellCheck={false}
                autoCorrect="off"
                autoComplete="off"
                autoCapitalize="off"
                placeholder={`Begin typing your ${activeGenre.label.toLowerCase()} here. Follow the generic structure stages and language features listed on the right...`}
                className="exam-editor-textarea w-full min-h-[58vh] text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none"
              />
            </div>

            {/* Genre Rules Checklist Sidebar */}
            <aside className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-blue-700" />
                  {activeGenre.label} Rules
                </h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  {activeGenre.purpose}
                </p>
              </div>

              <div className="border-t border-slate-100 pt-4 space-y-2">
                <p className="text-xs font-semibold text-slate-800">Generic Structure</p>
                <ol className="text-xs text-slate-600 space-y-1.5 list-decimal list-inside">
                  {activeGenre.genericStructure.map((stage) => (
                    <li key={stage}>{stage}</li>
                  ))}
                </ol>
              </div>

              <div className="border-t border-slate-100 pt-4 space-y-2">
                <p className="text-xs font-semibold text-slate-800">Language Features</p>
                <ul className="text-xs text-slate-600 space-y-1.5 list-disc list-inside">
                  {activeGenre.languageFeatures.map((feat) => (
                    <li key={feat}>{feat}</li>
                  ))}
                </ul>
              </div>

              <div className="border-t border-slate-100 pt-4 space-y-1.5 text-xs text-slate-500">
                <p className="font-semibold text-slate-800">Lockdown Active</p>
                <p>Copy/paste, tab switching, and split-screen are blocked. Exceeding {config.maxViolationsBeforeAutoSubmit} violations auto-submits your test.</p>
              </div>
            </aside>
          </div>
        </div>

        {/* Lockdown Violation Overlay */}
        {lockdown.isLockedOverlayOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="bg-white border border-red-200 rounded-xl p-8 max-w-md w-full space-y-5 text-center">
              <div className="w-12 h-12 rounded-full bg-red-100 text-red-700 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Lockdown Violation Detected
                </h2>
                <p className="text-sm text-red-700 font-medium">{lockdown.lockReason}</p>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Warning <span className="font-mono font-semibold tabular-nums">{lockdown.violationCount}</span> of{' '}
                  <span className="font-mono font-semibold tabular-nums">{config.maxViolationsBeforeAutoSubmit}</span>.
                  Further violations will automatically submit your exam to your teacher.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void lockdown.requestFullscreenLock()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
              >
                <Maximize2 className="w-4 h-4" />
                Return to Fullscreen &amp; Resume
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-10">
      {/* Intro Header */}
      <div className="flex items-start gap-4 max-w-4xl">
        <SchoolLogo size="md" className="border border-slate-200 p-0.5 mt-0.5" />
        <div className="space-y-2">
          <p className="text-xs font-medium text-blue-700">
            SMPN 4 · Student Writing Assessment · App Developer: AVILANOFA BAGUS BUDI
          </p>
          <h1 className="font-display text-3xl md:text-4xl font-semibold text-slate-900 text-balance">
            {config.title}
          </h1>
          <p className="text-sm md:text-base text-slate-600 leading-relaxed">
            {config.instructions}
          </p>
        </div>
      </div>

      {/* 2-Column Setup Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Student Identity & Genre Selection */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 md:p-8 flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <h2 className="text-base font-semibold text-slate-900">
              1. Student Details &amp; Text Type
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Full Name *
                </label>
                <input
                  type="text"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. Siti Rahma"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Class / Grade *
                </label>
                <input
                  type="text"
                  value={studentClass}
                  onChange={(e) => setStudentClass(e.target.value)}
                  maxLength={30}
                  placeholder="e.g. 8A"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Student ID / No.
                </label>
                <input
                  type="text"
                  value={studentNumber}
                  onChange={(e) => setStudentNumber(e.target.value)}
                  maxLength={30}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">
                Select Text Genre *
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {TEXT_TYPES.map((t) => {
                  const isActive = selectedType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedType(t.id)}
                      className={`px-3 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {t.id}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Topic / Essay Title *
              </label>
              <input
                type="text"
                value={promptTitle}
                onChange={(e) => setPromptTitle(e.target.value)}
                maxLength={200}
                placeholder={`Enter a ${selectedType.toLowerCase()} topic or pick one below`}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
              {!config.defaultTopicPrompt && (
                <div className="flex flex-wrap gap-2 mt-2.5">
                  {activeGenre.sampleTopics.map((topic) => (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => setPromptTitle(topic)}
                      className="text-xs text-slate-600 hover:text-blue-700 bg-slate-50 hover:bg-blue-50 border border-slate-200 rounded-md px-2.5 py-1 transition-colors"
                    >
                      {topic}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="text-xs text-slate-500 flex items-center gap-3 tabular-nums">
              <span>{config.durationMinutes} min limit</span>
              <span aria-hidden="true">·</span>
              <span>Min {config.minWords} words</span>
              <span aria-hidden="true">·</span>
              <span>{config.strictLockdown ? 'Fullscreen Lock' : 'Standard Mode'}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleStartExam()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-4 h-4" />
              Start Locked Test
            </button>
          </div>
        </div>

        {/* Right: Selected Genre Rubric Guide */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 md:p-8 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                2. {activeGenre.label} Guide
              </h2>
              <span className="text-xs text-slate-500">Automated Rubric</span>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">{activeGenre.purpose}</p>

            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-slate-800">Generic Structure (30%)</p>
              <ol className="text-xs text-slate-600 space-y-1.5 list-decimal list-inside">
                {activeGenre.genericStructure.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>

            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-slate-800">Language Functions (25%)</p>
              <ul className="text-xs text-slate-600 space-y-1.5 list-disc list-inside">
                {activeGenre.languageFeatures.map((feat) => (
                  <li key={feat}>{feat}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-800 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-blue-700" />
              Anti-Cheating Enforcement
            </p>
            <p className="leading-relaxed">
              During the exam, fullscreen mode is enforced and copy-paste, right-click, split-screen, and tab switching are blocked.
            </p>
          </div>
        </div>
      </div>

      {/* Student's Own Past Submissions */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Your Past Submissions</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Only your own evaluated essays appear here. Class-wide records are restricted to your teacher.
            </p>
          </div>
        </div>

        {loadingHistory ? (
          <div className="py-8 flex items-center justify-center text-sm text-slate-500 gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading your submissions...
          </div>
        ) : pastSubmissions.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
            No writing tests submitted yet. Fill in your details above and click Start Locked Test.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Topic</th>
                  <th className="py-2.5 px-3">Genre</th>
                  <th className="py-2.5 px-3 text-right">Words</th>
                  <th className="py-2.5 px-3 text-right">Structure</th>
                  <th className="py-2.5 px-3 text-right">Language</th>
                  <th className="py-2.5 px-3 text-right">Grammar</th>
                  <th className="py-2.5 px-3 text-right">Sentence</th>
                  <th className="py-2.5 px-3 text-right">Final</th>
                  <th className="py-2.5 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pastSubmissions.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 pr-4 font-medium text-slate-900 max-w-[220px] truncate">
                      {item.promptTitle}
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{item.textType}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                      {item.wordCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {item.genericStructureScore}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {item.languageFunctionScore}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {item.grammarScore}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {item.sentenceStructureScore}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {item.finalScore} ({item.gradeLetter})
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedHistoryItem(item)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        View Feedback
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

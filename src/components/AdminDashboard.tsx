import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  db,
  handleFirestoreError,
  isUserAdmin,
  OperationType,
} from '../lib/firebase';
import { exportSubmissionsToExcel } from '../lib/excelExport';
import {
  computeFinalScore,
  computeGradeLetter,
  TEXT_TYPES,
  type TextType,
} from '../shared/textTypes';
import type { ExamConfig, SubmissionRecord } from '../types/assessment';
import { RubricBreakdownView } from './RubricBreakdownView';
import { SchoolLogo } from './SchoolLogo';

interface AdminDashboardProps {
  user: User;
  config: ExamConfig;
  onConfigUpdated: (next: ExamConfig) => void;
}

function formatDateCell(createdAt: SubmissionRecord['createdAt']): string {
  if (!createdAt) return '-';
  const date =
    createdAt instanceof Date
      ? createdAt
      : typeof (createdAt as { toDate?: () => Date }).toDate === 'function'
        ? (createdAt as { toDate: () => Date }).toDate()
        : null;
  if (!date) return '-';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminDashboard({
  user,
  config,
  onConfigUpdated,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<'scores' | 'settings'>('scores');
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [genreFilter, setGenreFilter] = useState<'All' | TextType>('All');
  const [classFilter, setClassFilter] = useState<string>('All');
  const [integrityFilter, setIntegrityFilter] = useState<'all' | 'clean' | 'flagged'>('all');

  const [selectedSubmission, setSelectedSubmission] = useState<SubmissionRecord | null>(null);
  const [editScores, setEditScores] = useState({
    genericStructureScore: 0,
    languageFunctionScore: 0,
    grammarScore: 0,
    sentenceStructureScore: 0,
    teacherFeedback: '',
  });
  const [savingReview, setSavingReview] = useState(false);
  const [reviewSavedMsg, setReviewSavedMsg] = useState<string | null>(null);

  const [draftConfig, setDraftConfig] = useState<ExamConfig>(config);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSavedMsg, setConfigSavedMsg] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  useEffect(() => {
    setDraftConfig(config);
  }, [config]);

  const authorized = isUserAdmin(user);

  const loadAllSubmissions = useCallback(async () => {
    if (!authorized) return;
    setLoading(true);
    const path = 'submissions';
    try {
      const q = query(
        collection(db, path),
        orderBy('createdAt', 'desc'),
        limit(500),
      );
      const snap = await getDocs(q);
      const rows: SubmissionRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SubmissionRecord, 'id'>),
      }));
      setSubmissions(rows);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    } finally {
      setLoading(false);
    }
  }, [authorized]);

  useEffect(() => {
    void loadAllSubmissions();
  }, [loadAllSubmissions]);

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    submissions.forEach((s) => {
      if (s.studentClass) set.add(s.studentClass);
    });
    return Array.from(set).sort();
  }, [submissions]);

  const filteredSubmissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return submissions.filter((s) => {
      if (genreFilter !== 'All' && s.textType !== genreFilter) return false;
      if (classFilter !== 'All' && s.studentClass !== classFilter) return false;
      if (integrityFilter === 'clean' && s.violationCount > 0) return false;
      if (integrityFilter === 'flagged' && s.violationCount === 0) return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.studentClass.toLowerCase().includes(q) ||
        s.studentEmail.toLowerCase().includes(q) ||
        s.promptTitle.toLowerCase().includes(q)
      );
    });
  }, [submissions, searchQuery, genreFilter, classFilter, integrityFilter]);

  const kpis = useMemo(() => {
    const total = submissions.length;
    const avgFinal =
      total === 0
        ? 0
        : Math.round(submissions.reduce((sum, s) => sum + s.finalScore, 0) / total);
    const cleanCount = submissions.filter((s) => s.violationCount === 0).length;
    const flaggedCount = total - cleanCount;
    return { total, avgFinal, cleanCount, flaggedCount };
  }, [submissions]);

  const openSubmissionDetail = (item: SubmissionRecord) => {
    setSelectedSubmission(item);
    setEditScores({
      genericStructureScore: item.genericStructureScore,
      languageFunctionScore: item.languageFunctionScore,
      grammarScore: item.grammarScore,
      sentenceStructureScore: item.sentenceStructureScore,
      teacherFeedback: item.teacherFeedback,
    });
    setReviewSavedMsg(null);
  };

  const handleSaveTeacherReview = async () => {
    if (!selectedSubmission) return;
    setSavingReview(true);
    setReviewSavedMsg(null);

    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
    const genericStructureScore = clamp(editScores.genericStructureScore);
    const languageFunctionScore = clamp(editScores.languageFunctionScore);
    const grammarScore = clamp(editScores.grammarScore);
    const sentenceStructureScore = clamp(editScores.sentenceStructureScore);
    const finalScore = computeFinalScore({
      genericStructureScore,
      languageFunctionScore,
      grammarScore,
      sentenceStructureScore,
    });
    const gradeLetter = computeGradeLetter(finalScore);
    const teacherFeedback = editScores.teacherFeedback.trim().slice(0, 2400) || 'Reviewed by teacher.';

    const path = `submissions/${selectedSubmission.id}`;
    try {
      await updateDoc(doc(db, 'submissions', selectedSubmission.id), {
        genericStructureScore,
        languageFunctionScore,
        grammarScore,
        sentenceStructureScore,
        finalScore,
        gradeLetter,
        teacherFeedback,
        status: 'reviewed',
      });

      const updated: SubmissionRecord = {
        ...selectedSubmission,
        genericStructureScore,
        languageFunctionScore,
        grammarScore,
        sentenceStructureScore,
        finalScore,
        gradeLetter,
        teacherFeedback,
        status: 'reviewed',
      };

      setSelectedSubmission(updated);
      setSubmissions((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setReviewSavedMsg('Review and scores updated.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingReview(false);
    }
  };

  const handleDeleteSubmission = async (id: string) => {
    const path = `submissions/${id}`;
    try {
      await deleteDoc(doc(db, 'submissions', id));
      setSubmissions((prev) => prev.filter((row) => row.id !== id));
      if (selectedSubmission?.id === id) {
        setSelectedSubmission(null);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleSaveExamConfig = async () => {
    setConfigError(null);
    setConfigSavedMsg(null);

    const title = draftConfig.title.trim();
    const instructions = draftConfig.instructions.trim();
    const defaultTopicPrompt = draftConfig.defaultTopicPrompt.trim();
    const durationMinutes = Math.max(5, Math.min(120, Math.round(Number(draftConfig.durationMinutes) || 40)));
    const minWords = Math.max(10, Math.min(500, Math.round(Number(draftConfig.minWords) || 150)));
    const maxViolationsBeforeAutoSubmit = Math.max(
      1,
      Math.min(10, Math.round(Number(draftConfig.maxViolationsBeforeAutoSubmit) || 3)),
    );

    if (title.length < 3 || title.length > 150) {
      setConfigError('Assessment title must be between 3 and 150 characters.');
      return;
    }
    if (instructions.length < 10 || instructions.length > 1000) {
      setConfigError('Instructions must be between 10 and 1000 characters.');
      return;
    }

    setSavingConfig(true);
    const path = 'examConfigs/default';
    try {
      const payload = {
        title,
        instructions,
        defaultTopicPrompt: defaultTopicPrompt.slice(0, 500),
        durationMinutes,
        minWords,
        strictLockdown: Boolean(draftConfig.strictLockdown),
        maxViolationsBeforeAutoSubmit,
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      };
      await setDoc(doc(db, 'examConfigs', 'default'), payload);
      const savedConfig: ExamConfig = {
        title,
        instructions,
        defaultTopicPrompt: defaultTopicPrompt.slice(0, 500),
        durationMinutes,
        minWords,
        strictLockdown: Boolean(draftConfig.strictLockdown),
        maxViolationsBeforeAutoSubmit,
      };
      onConfigUpdated(savedConfig);
      setConfigSavedMsg('Exam settings saved and applied to all students.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setSavingConfig(false);
    }
  };

  if (!authorized) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-red-200 rounded-xl p-8 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-red-700 mx-auto" />
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Admin Access Restricted
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Student progress data and Excel exports are restricted exclusively to the verified administrator account ({ADMIN_EMAIL}).
          </p>
        </div>
      </div>
    );
  }

  if (selectedSubmission) {
    return (
      <div className="space-y-6 pb-12">
        <RubricBreakdownView
          submission={selectedSubmission}
          onBack={() => setSelectedSubmission(null)}
          backLabel="Back to All Student Scores"
        />

        {/* Teacher Override & Review Panel */}
        <div className="max-w-5xl mx-auto px-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Teacher Score Adjustment &amp; Review
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Adjust any criterion score or feedback below. Changes recalculate the weighted final score automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteSubmission(selectedSubmission.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Record
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Generic Structure (30%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editScores.genericStructureScore}
                  onChange={(e) =>
                    setEditScores((p) => ({ ...p, genericStructureScore: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Language Functions (25%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editScores.languageFunctionScore}
                  onChange={(e) =>
                    setEditScores((p) => ({ ...p, languageFunctionScore: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Grammar (25%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editScores.grammarScore}
                  onChange={(e) =>
                    setEditScores((p) => ({ ...p, grammarScore: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Sentence Structure (20%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editScores.sentenceStructureScore}
                  onChange={(e) =>
                    setEditScores((p) => ({ ...p, sentenceStructureScore: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Examiner Feedback
              </label>
              <textarea
                rows={3}
                value={editScores.teacherFeedback}
                onChange={(e) =>
                  setEditScores((p) => ({ ...p, teacherFeedback: e.target.value }))
                }
                maxLength={2400}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                {reviewSavedMsg && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    {reviewSavedMsg}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={savingReview}
                onClick={() => void handleSaveTeacherReview()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
              >
                {savingReview ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Adjusted Score
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
      {/* Header & Mode Tabs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <SchoolLogo size="md" className="border border-slate-200 p-0.5" />
          <div>
            <p className="text-xs font-medium text-blue-700">
              SMPN 4 Teacher Admin · {user.email} · App Developer: AVILANOFA BAGUS BUDI
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-semibold text-slate-900 mt-0.5">
              Student Progress &amp; Scorebook
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setActiveTab('scores')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'scores'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Student Scores ({submissions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Exam Lockdown Settings
          </button>
        </div>
      </div>

      {activeTab === 'settings' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 md:p-8 max-w-3xl space-y-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Assessment &amp; Lockdown Configuration
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Configure the test timer, minimum word requirement, and anti-cheating lockdown rules for all students.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Assessment Title
              </label>
              <input
                type="text"
                value={draftConfig.title}
                onChange={(e) => setDraftConfig((p) => ({ ...p, title: e.target.value }))}
                maxLength={150}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Student Instructions
              </label>
              <textarea
                rows={3}
                value={draftConfig.instructions}
                onChange={(e) => setDraftConfig((p) => ({ ...p, instructions: e.target.value }))}
                maxLength={1000}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Fixed Topic Prompt (leave blank to let students choose or enter their own topic)
              </label>
              <input
                type="text"
                value={draftConfig.defaultTopicPrompt}
                onChange={(e) =>
                  setDraftConfig((p) => ({ ...p, defaultTopicPrompt: e.target.value }))
                }
                maxLength={500}
                placeholder="Optional assigned topic for all students"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Time Limit (minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={draftConfig.durationMinutes}
                  onChange={(e) =>
                    setDraftConfig((p) => ({ ...p, durationMinutes: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Minimum Word Count
                </label>
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={draftConfig.minWords}
                  onChange={(e) =>
                    setDraftConfig((p) => ({ ...p, minWords: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Max Violations (Auto-Submit)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={draftConfig.maxViolationsBeforeAutoSubmit}
                  onChange={(e) =>
                    setDraftConfig((p) => ({
                      ...p,
                      maxViolationsBeforeAutoSubmit: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <label className="flex items-center gap-3 pt-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draftConfig.strictLockdown}
                onChange={(e) =>
                  setDraftConfig((p) => ({ ...p, strictLockdown: e.target.checked }))
                }
                className="w-4 h-4 text-blue-700 rounded border-slate-300"
              />
              <span className="text-sm text-slate-700">
                Enforce strict screen lock (fullscreen, block tab-switching, split-screen detection, and disable copy/paste)
              </span>
            </label>
          </div>

          {configError && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              {configError}
            </p>
          )}
          {configSavedMsg && (
            <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              {configSavedMsg}
            </p>
          )}

          <div className="pt-2">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveExamConfig()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
            >
              {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Exam Settings
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Total Submissions</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {kpis.total}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Class Average Final Score</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {kpis.avgFinal} <span className="text-sm font-normal text-slate-400">/ 100</span>
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Clean Exam Sessions</p>
              <p className="font-mono text-2xl font-semibold text-emerald-700 tabular-nums mt-1">
                {kpis.cleanCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Lockdown Violations Flagged</p>
              <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-1">
                {kpis.flaggedCount}
              </p>
            </div>
          </div>

          {/* Filter & Excel Export Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[210px] max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search student, class, topic..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>

              <select
                value={genreFilter}
                onChange={(e) => setGenreFilter(e.target.value as 'All' | TextType)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="All">All Text Types</option>
                {TEXT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id} Text
                  </option>
                ))}
              </select>

              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="All">All Classes</option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    Class {cls}
                  </option>
                ))}
              </select>

              <select
                value={integrityFilter}
                onChange={(e) =>
                  setIntegrityFilter(e.target.value as 'all' | 'clean' | 'flagged')
                }
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="all">All Integrity</option>
                <option value="clean">Clean Sessions Only</option>
                <option value="flagged">With Violations</option>
              </select>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadAllSubmissions()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                disabled={filteredSubmissions.length === 0}
                onClick={() => exportSubmissionsToExcel(filteredSubmissions)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download Excel (.xlsx)
              </button>
            </div>
          </div>

          {/* Data Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading student records...
              </div>
            ) : filteredSubmissions.length === 0 ? (
              <div className="py-16 text-center px-6 space-y-2">
                <p className="text-sm font-medium text-slate-800">No student submissions found</p>
                <p className="text-xs text-slate-500">
                  {submissions.length === 0
                    ? 'Submissions will appear here automatically as students complete their writing exams.'
                    : 'Adjust your search or filter criteria to see matching student records.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-3">Class</th>
                      <th className="py-3 px-3">Genre</th>
                      <th className="py-3 px-3">Topic</th>
                      <th className="py-3 px-3 text-right">Struct</th>
                      <th className="py-3 px-3 text-right">Lang</th>
                      <th className="py-3 px-3 text-right">Gram</th>
                      <th className="py-3 px-3 text-right">Sent</th>
                      <th className="py-3 px-3 text-right">Final</th>
                      <th className="py-3 px-3 text-right">Violations</th>
                      <th className="py-3 px-3">Submitted</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredSubmissions.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{s.studentName}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                            {s.studentEmail}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                          {s.studentClass}
                        </td>
                        <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                          {s.textType}
                        </td>
                        <td className="py-3 px-3 text-slate-800 max-w-[180px] truncate">
                          {s.promptTitle}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {s.genericStructureScore}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {s.languageFunctionScore}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {s.grammarScore}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {s.sentenceStructureScore}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {s.finalScore} ({s.gradeLetter})
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {s.violationCount > 0 ? (
                            <span className="text-red-700 font-semibold">
                              {s.violationCount} flagged
                            </span>
                          ) : (
                            <span className="text-emerald-700">0</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-500 whitespace-nowrap tabular-nums">
                          {formatDateCell(s.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openSubmissionDetail(s)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline mr-3"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteSubmission(s.id)}
                            aria-label={`Delete submission by ${s.studentName}`}
                            className="inline-flex items-center text-slate-400 hover:text-red-700 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

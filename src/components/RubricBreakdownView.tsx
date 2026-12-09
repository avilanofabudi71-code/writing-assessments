import { CheckCircle2, AlertTriangle, ShieldAlert, Clock, FileText } from 'lucide-react';
import type { SubmissionRecord } from '../types/assessment';
import { RUBRIC_WEIGHTS } from '../shared/textTypes';

interface RubricBreakdownViewProps {
  submission: SubmissionRecord;
  onBack?: () => void;
  backLabel?: string;
}

function getScoreTone(score: number): { bar: string; text: string; label: string } {
  if (score >= 85) {
    return { bar: 'bg-emerald-600', text: 'text-emerald-700', label: 'Strong' };
  }
  if (score >= 70) {
    return { bar: 'bg-blue-700', text: 'text-blue-700', label: 'Proficient' };
  }
  if (score >= 55) {
    return { bar: 'bg-amber-600', text: 'text-amber-700', label: 'Developing' };
  }
  return { bar: 'bg-red-600', text: 'text-red-700', label: 'Needs Improvement' };
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function RubricBreakdownView({
  submission,
  onBack,
  backLabel = 'Back to Exam Setup',
}: RubricBreakdownViewProps) {
  const criteria = [
    {
      name: 'Generic Structure',
      weight: `${Math.round(RUBRIC_WEIGHTS.genericStructure * 100)}%`,
      score: submission.genericStructureScore,
      analysis: submission.structureAnalysis,
    },
    {
      name: 'Language Functions',
      weight: `${Math.round(RUBRIC_WEIGHTS.languageFunction * 100)}%`,
      score: submission.languageFunctionScore,
      analysis: submission.languageAnalysis,
    },
    {
      name: 'Grammar & Tenses',
      weight: `${Math.round(RUBRIC_WEIGHTS.grammar * 100)}%`,
      score: submission.grammarScore,
      analysis: submission.grammarAnalysis,
    },
    {
      name: 'Sentence Structure',
      weight: `${Math.round(RUBRIC_WEIGHTS.sentenceStructure * 100)}%`,
      score: submission.sentenceStructureScore,
      analysis: submission.sentenceAnalysis,
    },
  ];

  const finalTone = getScoreTone(submission.finalScore);

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      {onBack && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="text-sm font-medium text-blue-700 hover:text-blue-800 hover:underline transition-colors"
          >
            &larr; {backLabel}
          </button>
        </div>
      )}

      {/* Summary Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 md:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{submission.textType} Text</span>
            <span aria-hidden="true">·</span>
            <span>Class {submission.studentClass}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" />
              <span className="tabular-nums">{submission.wordCount} words</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              <span className="tabular-nums">{formatDuration(submission.durationSeconds)}</span>
            </span>
          </div>
          <h2 className="font-display text-2xl md:text-3xl font-semibold text-slate-900 text-balance">
            {submission.promptTitle}
          </h2>
          <p className="text-sm text-slate-600">
            Submitted by <span className="font-medium text-slate-900">{submission.studentName}</span>
            {submission.studentNumber ? ` (${submission.studentNumber})` : ''}
          </p>
        </div>

        <div className="flex items-center gap-6 pt-4 md:pt-0 border-t md:border-t-0 md:border-l border-slate-200 md:pl-8 shrink-0">
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">Final Score</p>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-4xl font-semibold text-slate-900 tabular-nums">
                {submission.finalScore}
              </span>
              <span className="text-sm text-slate-400 font-mono">/ 100</span>
            </div>
            <p className={`text-xs font-medium mt-1 ${finalTone.text}`}>
              {finalTone.label}
            </p>
          </div>
          <div className="w-16 h-16 rounded-xl bg-slate-900 text-white flex flex-col items-center justify-center">
            <span className="text-[11px] text-slate-300">Grade</span>
            <span className="font-display text-2xl font-bold leading-none mt-0.5">
              {submission.gradeLetter}
            </span>
          </div>
        </div>
      </div>

      {/* Integrity Notice */}
      {submission.violationCount > 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-amber-900">
              Lockdown Integrity Alert — {submission.violationCount} Violation(s) Logged
              {submission.autoSubmittedDueToViolation ? ' (Auto-Submitted)' : ''}
            </p>
            <ul className="text-xs text-amber-800 space-y-1 list-disc list-inside">
              {submission.violationLog.map((entry, idx) => (
                <li key={idx}>{entry}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-3.5 flex items-center gap-2.5 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>Clean exam session — zero tab switches, split-screen, or copy-paste violations detected.</span>
        </div>
      )}

      {/* 4 Rubric Criteria Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {criteria.map((c) => {
          const tone = getScoreTone(c.score);
          return (
            <div key={c.name} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{c.name}</h3>
                  <p className="text-xs text-slate-500">Weight {c.weight}</p>
                </div>
                <div className="text-right">
                  <span className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                    {c.score}
                  </span>
                  <span className="text-xs text-slate-400 font-mono"> / 100</span>
                </div>
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${tone.bar}`}
                  style={{ width: `${c.score}%` }}
                />
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">{c.analysis}</p>
            </div>
          );
        })}
      </div>

      {/* Overall Teacher Feedback */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2">
        <div className="flex items-center gap-2 text-slate-900">
          <AlertTriangle className="w-4 h-4 text-blue-700 shrink-0 hidden" />
          <h3 className="text-sm font-semibold text-slate-900">Examiner Summary Feedback</h3>
        </div>
        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
          {submission.teacherFeedback}
        </p>
      </div>

      {/* Submitted Text */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Submitted Essay Text</h3>
        <div className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-lg p-5">
          {submission.essayText || '(No text was written before auto-submission.)'}
        </div>
      </div>
    </div>
  );
}

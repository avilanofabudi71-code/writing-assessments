import * as XLSX from 'xlsx';
import type { SubmissionRecord } from '../types/assessment';
import { TEXT_TYPES } from '../shared/textTypes';

function formatTimestamp(createdAt: SubmissionRecord['createdAt']): string {
  if (!createdAt) return '';
  if (createdAt instanceof Date) {
    return createdAt.toLocaleString();
  }
  if (typeof (createdAt as { toDate?: () => Date }).toDate === 'function') {
    return (createdAt as { toDate: () => Date }).toDate().toLocaleString();
  }
  return '';
}

export function exportSubmissionsToExcel(
  submissions: SubmissionRecord[],
  filenamePrefix = 'student-writing-scores',
): void {
  const detailRows = submissions.map((s, index) => ({
    No: index + 1,
    'Student Name': s.studentName,
    Class: s.studentClass,
    'Student ID / No.': s.studentNumber || '-',
    'Student Email': s.studentEmail,
    'Text Type': s.textType,
    'Topic / Title': s.promptTitle,
    'Word Count': s.wordCount,
    'Duration (sec)': s.durationSeconds,
    'Generic Structure (30%)': s.genericStructureScore,
    'Language Functions (25%)': s.languageFunctionScore,
    'Grammar (25%)': s.grammarScore,
    'Sentence Structure (20%)': s.sentenceStructureScore,
    'Final Score': s.finalScore,
    Grade: s.gradeLetter,
    Violations: s.violationCount,
    'Auto-Submitted': s.autoSubmittedDueToViolation ? 'Yes' : 'No',
    'Violation Log': s.violationLog.join(' | ') || 'None',
    Status: s.status === 'reviewed' ? 'Reviewed' : 'Submitted',
    'Submitted At': formatTimestamp(s.createdAt),
    'Examiner Feedback': s.teacherFeedback,
    'Essay Text': s.essayText,
  }));

  const summaryRows = TEXT_TYPES.map((genre) => {
    const matching = submissions.filter((s) => s.textType === genre.id);
    const count = matching.length;
    const avg = (picker: (item: SubmissionRecord) => number) =>
      count === 0
        ? 0
        : Number((matching.reduce((sum, item) => sum + picker(item), 0) / count).toFixed(1));

    return {
      'Text Type': genre.label,
      'Total Submissions': count,
      'Avg Generic Structure': avg((i) => i.genericStructureScore),
      'Avg Language Functions': avg((i) => i.languageFunctionScore),
      'Avg Grammar': avg((i) => i.grammarScore),
      'Avg Sentence Structure': avg((i) => i.sentenceStructureScore),
      'Avg Final Score': avg((i) => i.finalScore),
      'Sessions With Violations': matching.filter((i) => i.violationCount > 0).length,
    };
  });

  const workbook = XLSX.utils.book_new();

  const detailSheet = XLSX.utils.json_to_sheet(
    detailRows.length > 0
      ? detailRows
      : [
          {
            No: '',
            'Student Name': 'No submissions available',
          },
        ],
  );
  detailSheet['!cols'] = [
    { wch: 5 },
    { wch: 22 },
    { wch: 10 },
    { wch: 14 },
    { wch: 28 },
    { wch: 13 },
    { wch: 28 },
    { wch: 11 },
    { wch: 14 },
    { wch: 22 },
    { wch: 22 },
    { wch: 14 },
    { wch: 22 },
    { wch: 12 },
    { wch: 8 },
    { wch: 11 },
    { wch: 14 },
    { wch: 36 },
    { wch: 11 },
    { wch: 22 },
    { wch: 45 },
    { wch: 60 },
  ];

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet['!cols'] = [
    { wch: 20 },
    { wch: 18 },
    { wch: 22 },
    { wch: 22 },
    { wch: 14 },
    { wch: 22 },
    { wch: 16 },
    { wch: 24 },
  ];

  XLSX.utils.book_append_sheet(workbook, detailSheet, 'Student Scores');
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Genre Summary');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filenamePrefix}-${dateStamp}.xlsx`);
}

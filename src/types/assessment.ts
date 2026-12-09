import type { Timestamp } from 'firebase/firestore';
import type { GradeLetter, TextType } from '../shared/textTypes';

export interface ExamConfig {
  title: string;
  instructions: string;
  defaultTopicPrompt: string;
  durationMinutes: number;
  minWords: number;
  strictLockdown: boolean;
  maxViolationsBeforeAutoSubmit: number;
  updatedAt?: Timestamp;
  updatedByUid?: string;
}

export const DEFAULT_EXAM_CONFIG: ExamConfig = {
  title: 'English Writing Competency Assessment',
  instructions:
    'Select your assigned text type, enter a clear title, and compose your response in English. Stay in fullscreen mode until you submit; switching tabs, exiting fullscreen, splitting the screen, or copying and pasting is prohibited.',
  defaultTopicPrompt: '',
  durationMinutes: 40,
  minWords: 150,
  strictLockdown: true,
  maxViolationsBeforeAutoSubmit: 3,
};

export interface EvaluationResult {
  genericStructureScore: number;
  languageFunctionScore: number;
  grammarScore: number;
  sentenceStructureScore: number;
  finalScore: number;
  gradeLetter: GradeLetter;
  structureAnalysis: string;
  languageAnalysis: string;
  grammarAnalysis: string;
  sentenceAnalysis: string;
  teacherFeedback: string;
}

export interface SubmissionRecord extends EvaluationResult {
  id: string;
  studentUid: string;
  studentEmail: string;
  studentName: string;
  studentClass: string;
  studentNumber: string;
  textType: TextType;
  promptTitle: string;
  essayText: string;
  wordCount: number;
  durationSeconds: number;
  violationCount: number;
  violationLog: string[];
  autoSubmittedDueToViolation: boolean;
  status: 'submitted' | 'reviewed';
  createdAt?: Timestamp | Date | null;
}

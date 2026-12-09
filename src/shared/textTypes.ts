export type TextType = 'Recount' | 'Narrative' | 'Procedure' | 'Report' | 'Descriptive';

export type GradeLetter = 'A' | 'B' | 'C' | 'D' | 'E';

export interface TextTypeRule {
  id: TextType;
  label: string;
  purpose: string;
  genericStructure: string[];
  languageFeatures: string[];
  sampleTopics: string[];
}

export const TEXT_TYPES: TextTypeRule[] = [
  {
    id: 'Recount',
    label: 'Recount Text',
    purpose: 'Retell past events or personal experiences in chronological order.',
    genericStructure: [
      'Orientation (who, where, when)',
      'Events (chronological sequence of occurrences)',
      'Re-orientation (personal summary or closing comment)',
    ],
    languageFeatures: [
      'Simple Past Tense (went, visited, saw)',
      'Action verbs & specific participants',
      'Time connectives (first, then, after that, finally)',
      'Adverbs of time and place',
    ],
    sampleTopics: [
      'My Unforgettable School Trip',
      'A Busy Weekend at Home',
      'My First Time Joining a Competition',
    ],
  },
  {
    id: 'Narrative',
    label: 'Narrative Text',
    purpose: 'Entertain readers with an imaginative story featuring conflict and resolution.',
    genericStructure: [
      'Orientation (characters, time, setting)',
      'Complication (rising conflict or crisis)',
      'Resolution (how the problem is solved)',
      'Re-orientation / Coda (optional moral lesson)',
    ],
    languageFeatures: [
      'Past Tenses (Simple Past & Past Continuous)',
      'Action verbs & saying verbs (said, shouted, whispered)',
      'Time conjunctions (once upon a time, suddenly, eventually)',
      'Descriptive adjectives and dialogue',
    ],
    sampleTopics: [
      'The Honest Woodcutter',
      'Lost in the Enchanted Forest',
      'The Secret of the Old Clocktower',
    ],
  },
  {
    id: 'Procedure',
    label: 'Procedure Text',
    purpose: 'Guide the reader step-by-step on how to make, do, or operate something.',
    genericStructure: [
      'Goal / Aim (clear title or objective)',
      'Materials / Ingredients / Tools (items needed)',
      'Steps (ordered sequence of instructions)',
    ],
    languageFeatures: [
      'Imperative sentences (cut, mix, plug in, stir)',
      'Simple Present Tense',
      'Temporal conjunctions (first, next, then, finally)',
      'Adverbs of manner and precision (slowly, for 5 minutes)',
    ],
    sampleTopics: [
      'How to Make Iced Lemon Tea',
      'How to Create a Study Schedule',
      'How to Operate a Digital Projector Safely',
    ],
  },
  {
    id: 'Report',
    label: 'Report Text',
    purpose: 'Present factual, objective information about a general class of things or phenomena.',
    genericStructure: [
      'General Classification (defines the class or phenomenon)',
      'Description (parts, qualities, habitats, habits, or functions)',
    ],
    languageFeatures: [
      'Simple Present Tense (timeless factual statements)',
      'General nouns (e.g., Komodo dragons, volcanoes, smartphones)',
      'Relating verbs (is, are, has, consists of)',
      'Technical or domain-specific vocabulary',
    ],
    sampleTopics: [
      'Komodo Dragons',
      'Tropical Rainforests',
      'Solar Energy',
    ],
  },
  {
    id: 'Descriptive',
    label: 'Descriptive Text',
    purpose: 'Describe a specific person, place, or object in vivid detail.',
    genericStructure: [
      'Identification (introduces the specific subject)',
      'Description (appearance, parts, qualities, characteristics)',
    ],
    languageFeatures: [
      'Simple Present Tense',
      'Specific participants (My Favorite Teacher, Borobudur Temple)',
      'Vivid adjectives and sensory details',
      'Linking verbs (is, looks, feels, smells, has)',
    ],
    sampleTopics: [
      'My Favorite Place at School',
      'Borobudur Temple',
      'My Best Friend',
    ],
  },
];

export const TEXT_TYPE_MAP: Record<TextType, TextTypeRule> = TEXT_TYPES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TextType, TextTypeRule>,
);

export const RUBRIC_WEIGHTS = {
  genericStructure: 0.3,
  languageFunction: 0.25,
  grammar: 0.25,
  sentenceStructure: 0.2,
} as const;

export function computeFinalScore(scores: {
  genericStructureScore: number;
  languageFunctionScore: number;
  grammarScore: number;
  sentenceStructureScore: number;
}): number {
  const weighted =
    scores.genericStructureScore * RUBRIC_WEIGHTS.genericStructure +
    scores.languageFunctionScore * RUBRIC_WEIGHTS.languageFunction +
    scores.grammarScore * RUBRIC_WEIGHTS.grammar +
    scores.sentenceStructureScore * RUBRIC_WEIGHTS.sentenceStructure;
  return Math.max(0, Math.min(100, Math.round(weighted)));
}

export function computeGradeLetter(finalScore: number): GradeLetter {
  if (finalScore >= 90) return 'A';
  if (finalScore >= 80) return 'B';
  if (finalScore >= 70) return 'C';
  if (finalScore >= 60) return 'D';
  return 'E';
}

import type { IncomingMessage, ServerResponse } from 'http';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

type TextType = 'Recount' | 'Narrative' | 'Procedure' | 'Report' | 'Descriptive';

interface GenreSpec {
  label: string;
  purpose: string;
  genericStructure: string[];
  languageFeatures: string[];
}

const GENRE_SPECS: Record<TextType, GenreSpec> = {
  Recount: {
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
  },
  Narrative: {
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
  },
  Procedure: {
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
  },
  Report: {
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
  },
  Descriptive: {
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
  },
};

function clampScore(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const textType = body.textType as TextType | undefined;
    const promptTitle = typeof body.promptTitle === 'string' ? body.promptTitle.trim() : '';
    const essayText = typeof body.essayText === 'string' ? body.essayText.trim() : '';
    const autoSubmitted = Boolean(body.autoSubmittedDueToViolation);

    if (!textType || !GENRE_SPECS[textType]) {
      return sendJson(res, 400, { error: 'Invalid text type selected.' });
    }
    if (!promptTitle || promptTitle.length < 2) {
      return sendJson(res, 400, { error: 'Prompt title is required.' });
    }

    const words = essayText.split(/\s+/).filter(Boolean);

    if (autoSubmitted && words.length < 5) {
      return sendJson(res, 200, {
        genericStructureScore: 0,
        languageFunctionScore: 0,
        grammarScore: 0,
        sentenceStructureScore: 0,
        finalScore: 0,
        gradeLetter: 'E',
        structureAnalysis: 'No sufficient text was written before lockdown auto-submission.',
        languageAnalysis: 'No sufficient text was written before lockdown auto-submission.',
        grammarAnalysis: 'No sufficient text was written before lockdown auto-submission.',
        sentenceAnalysis: 'No sufficient text was written before lockdown auto-submission.',
        teacherFeedback:
          'Assessment was automatically submitted due to lockdown policy violations before a substantive response was written.',
      });
    }

    if (essayText.length < 20 || words.length < 5) {
      return sendJson(res, 400, {
        error: 'Please write at least 5 words (20 characters) before submitting for evaluation.',
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return sendJson(res, 500, {
        error: 'Gemini API key is not configured on the server.',
      });
    }

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const genreRule = GENRE_SPECS[textType];

    const systemInstruction = `You are a strict, fair, and constructive English writing examiner for secondary school (SMP) students.
Evaluate the student's typed text strictly against the common English curriculum rules for "${genreRule.label}".

Genre Specification for ${genreRule.label}:
- Communicative Purpose: ${genreRule.purpose}
- Required Generic Structure: ${genreRule.genericStructure.join(' -> ')}
- Required Language Features: ${genreRule.languageFeatures.join('; ')}

Scoring Rubric (0 to 100 integer per criterion):
1. genericStructureScore (30%): Adherence to the required generic structure stages of ${genreRule.label}, logical paragraph organization, and completeness of stages.
2. languageFunctionScore (25%): Fulfillment of communicative purpose and accurate use of genre-specific language features (e.g., expected tense, conjunctions/connectives, imperative/action/relating verbs, general vs. specific nouns).
3. grammarScore (25%): Tense consistency, subject-verb agreement, articles, prepositions, pronouns, and morphology.
4. sentenceStructureScore (20%): Sentence completeness (no fragments or comma splices/run-ons), variety of simple/compound/complex sentences, punctuation, and capitalization.

Critical Grading Rules:
- If the text is written in the WRONG genre (e.g., a story instead of a Procedure text) or is gibberish/copy-pasted filler, score genericStructureScore and languageFunctionScore strictly low (0-35).
- Keep each analysis field concise (2-3 clear sentences citing concrete evidence from the student's text).
- Keep teacherFeedback constructive and specific (2-4 sentences).`;

    const userPrompt = `Selected Text Type: ${genreRule.label}
Topic / Title: ${promptTitle}
Word Count: ${words.length}

Student Text:
"""
${essayText.slice(0, 15000)}
"""`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userPrompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            genericStructureScore: { type: Type.INTEGER },
            languageFunctionScore: { type: Type.INTEGER },
            grammarScore: { type: Type.INTEGER },
            sentenceStructureScore: { type: Type.INTEGER },
            structureAnalysis: { type: Type.STRING },
            languageAnalysis: { type: Type.STRING },
            grammarAnalysis: { type: Type.STRING },
            sentenceAnalysis: { type: Type.STRING },
            teacherFeedback: { type: Type.STRING },
          },
          required: [
            'genericStructureScore',
            'languageFunctionScore',
            'grammarScore',
            'sentenceStructureScore',
            'structureAnalysis',
            'languageAnalysis',
            'grammarAnalysis',
            'sentenceAnalysis',
            'teacherFeedback',
          ],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return sendJson(res, 502, { error: 'Empty evaluation response from AI grader.' });
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const genericStructureScore = clampScore(parsed.genericStructureScore);
    const languageFunctionScore = clampScore(parsed.languageFunctionScore);
    const grammarScore = clampScore(parsed.grammarScore);
    const sentenceStructureScore = clampScore(parsed.sentenceStructureScore);

    const finalScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          genericStructureScore * 0.3 +
            languageFunctionScore * 0.25 +
            grammarScore * 0.25 +
            sentenceStructureScore * 0.2,
        ),
      ),
    );
    const gradeLetter =
      finalScore >= 90
        ? 'A'
        : finalScore >= 80
          ? 'B'
          : finalScore >= 70
            ? 'C'
            : finalScore >= 60
              ? 'D'
              : 'E';

    return sendJson(res, 200, {
      genericStructureScore,
      languageFunctionScore,
      grammarScore,
      sentenceStructureScore,
      finalScore,
      gradeLetter,
      structureAnalysis: String(parsed.structureAnalysis || 'Evaluated.').slice(0, 1450),
      languageAnalysis: String(parsed.languageAnalysis || 'Evaluated.').slice(0, 1450),
      grammarAnalysis: String(parsed.grammarAnalysis || 'Evaluated.').slice(0, 1450),
      sentenceAnalysis: String(parsed.sentenceAnalysis || 'Evaluated.').slice(0, 1450),
      teacherFeedback: String(parsed.teacherFeedback || 'Evaluated.').slice(0, 2400),
    });
  } catch (err) {
    console.error('Evaluation error:', err);
    const message = err instanceof Error ? err.message : 'Failed to evaluate submission.';
    return sendJson(res, 500, { error: message });
  }
}

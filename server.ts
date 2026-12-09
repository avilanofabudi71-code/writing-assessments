import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  TEXT_TYPE_MAP,
  TextType,
  computeFinalScore,
  computeGradeLetter,
} from './src/shared/textTypes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface EvaluateRequestBody {
  textType: TextType;
  promptTitle: string;
  essayText: string;
  autoSubmittedDueToViolation?: boolean;
}

function clampScore(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/evaluate', async (req, res) => {
    try {
      const body = req.body as Partial<EvaluateRequestBody>;
      const textType = body.textType;
      const promptTitle = typeof body.promptTitle === 'string' ? body.promptTitle.trim() : '';
      const essayText = typeof body.essayText === 'string' ? body.essayText.trim() : '';
      const autoSubmitted = Boolean(body.autoSubmittedDueToViolation);

      if (!textType || !TEXT_TYPE_MAP[textType]) {
        return res.status(400).json({ error: 'Invalid text type selected.' });
      }
      if (!promptTitle || promptTitle.length < 2) {
        return res.status(400).json({ error: 'Prompt title is required.' });
      }

      const words = essayText.split(/\s+/).filter(Boolean);

      if (autoSubmitted && words.length < 5) {
        return res.json({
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
        return res.status(400).json({
          error: 'Please write at least 5 words (20 characters) before submitting for evaluation.',
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'Gemini API key is not configured on the server.',
        });
      }

      const genreRule = TEXT_TYPE_MAP[textType];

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
              genericStructureScore: {
                type: Type.INTEGER,
                description: 'Score from 0 to 100 for generic structure adherence.',
              },
              languageFunctionScore: {
                type: Type.INTEGER,
                description: 'Score from 0 to 100 for genre language functions and features.',
              },
              grammarScore: {
                type: Type.INTEGER,
                description: 'Score from 0 to 100 for grammar and tense accuracy.',
              },
              sentenceStructureScore: {
                type: Type.INTEGER,
                description: 'Score from 0 to 100 for sentence construction and mechanics.',
              },
              structureAnalysis: {
                type: Type.STRING,
                description: 'Concise analysis of the generic structure (max 1200 chars).',
              },
              languageAnalysis: {
                type: Type.STRING,
                description: 'Concise analysis of language functions and features (max 1200 chars).',
              },
              grammarAnalysis: {
                type: Type.STRING,
                description: 'Concise analysis of grammar accuracy (max 1200 chars).',
              },
              sentenceAnalysis: {
                type: Type.STRING,
                description: 'Concise analysis of sentence structure and punctuation (max 1200 chars).',
              },
              teacherFeedback: {
                type: Type.STRING,
                description: 'Constructive summary feedback for the student and teacher (max 2000 chars).',
              },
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
        return res.status(502).json({ error: 'Empty evaluation response from AI grader.' });
      }

      const parsed = JSON.parse(rawText) as {
        genericStructureScore: number;
        languageFunctionScore: number;
        grammarScore: number;
        sentenceStructureScore: number;
        structureAnalysis: string;
        languageAnalysis: string;
        grammarAnalysis: string;
        sentenceAnalysis: string;
        teacherFeedback: string;
      };

      const genericStructureScore = clampScore(parsed.genericStructureScore);
      const languageFunctionScore = clampScore(parsed.languageFunctionScore);
      const grammarScore = clampScore(parsed.grammarScore);
      const sentenceStructureScore = clampScore(parsed.sentenceStructureScore);
      const finalScore = computeFinalScore({
        genericStructureScore,
        languageFunctionScore,
        grammarScore,
        sentenceStructureScore,
      });
      const gradeLetter = computeGradeLetter(finalScore);

      return res.json({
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
      return res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Scripta Assessment server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

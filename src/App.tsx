import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  FileSpreadsheet,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  isUserAdmin,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import { RUBRIC_WEIGHTS, TEXT_TYPES } from './shared/textTypes';
import { DEFAULT_EXAM_CONFIG, type ExamConfig } from './types/assessment';
import { StudentExamPortal } from './components/StudentExamPortal';
import { AdminDashboard } from './components/AdminDashboard';
import { SchoolLogo } from './components/SchoolLogo';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeView, setActiveView] = useState<'exam' | 'admin'>('exam');
  const [examConfig, setExamConfig] = useState<ExamConfig>(DEFAULT_EXAM_CONFIG);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (isUserAdmin(nextUser)) {
        setActiveView('admin');
      } else {
        setActiveView('exam');
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    async function fetchExamConfig() {
      const path = 'examConfigs/default';
      try {
        const snap = await getDoc(doc(db, 'examConfigs', 'default'));
        if (!cancelled && snap.exists()) {
          const data = snap.data() as ExamConfig;
          setExamConfig({
            title: data.title || DEFAULT_EXAM_CONFIG.title,
            instructions: data.instructions || DEFAULT_EXAM_CONFIG.instructions,
            defaultTopicPrompt: data.defaultTopicPrompt ?? '',
            durationMinutes: data.durationMinutes || DEFAULT_EXAM_CONFIG.durationMinutes,
            minWords: data.minWords || DEFAULT_EXAM_CONFIG.minWords,
            strictLockdown:
              typeof data.strictLockdown === 'boolean'
                ? data.strictLockdown
                : DEFAULT_EXAM_CONFIG.strictLockdown,
            maxViolationsBeforeAutoSubmit:
              data.maxViolationsBeforeAutoSubmit ||
              DEFAULT_EXAM_CONFIG.maxViolationsBeforeAutoSubmit,
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, path);
      }
    }

    void fetchExamConfig();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const handleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign-in failed. Please try again.';
      setAuthError(message);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setActiveView('exam');
  };

  const admin = isUserAdmin(user);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
          <span>Loading Scripta Assessment...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            if (user) setActiveView(admin ? 'admin' : 'exam');
          }}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          <SchoolLogo size="sm" />
          <span>SMPN 4 Scripta</span>
        </a>

        {user ? (
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveView('exam')}
              className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
                activeView === 'exam'
                  ? 'text-slate-900 border-b-2 border-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              Writing Exam
            </button>
            {admin && (
              <button
                type="button"
                onClick={() => setActiveView('admin')}
                className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
                  activeView === 'admin'
                    ? 'text-slate-900 border-b-2 border-blue-700'
                    : 'hover:text-slate-900'
                }`}
              >
                Admin Scorebook
              </button>
            )}
          </nav>
        ) : (
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#genres" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Text Genres
            </a>
            <a href="#rubric" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Scoring Rubric
            </a>
            <a href="#lockdown" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Exam Lock
            </a>
          </nav>
        )}

        <div className="flex items-center gap-4 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {signingIn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogIn className="w-3.5 h-3.5" />
              )}
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Mobile Workspace Switcher for Signed-In Admin */}
      {user && admin && (
        <div className="md:hidden bg-white border-b border-slate-200 px-6 py-2.5 flex items-center gap-4 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveView('exam')}
            className={activeView === 'exam' ? 'text-blue-700 font-semibold' : 'text-slate-600'}
          >
            Writing Exam
          </button>
          <span className="text-slate-300">/</span>
          <button
            type="button"
            onClick={() => setActiveView('admin')}
            className={activeView === 'admin' ? 'text-blue-700 font-semibold' : 'text-slate-600'}
          >
            Admin Scorebook
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {!user ? (
          <div className="max-w-6xl mx-auto px-6 py-12 space-y-16">
            {/* Hero 2-Column Split */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-8 md:p-10 flex flex-col justify-between space-y-8">
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <SchoolLogo size="lg" className="border border-slate-200 p-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-blue-700">
                        SMPN 4 · Secondary English Writing &amp; Assessment Portal
                      </p>
                      <p className="text-xs text-slate-500">
                        App Developer: <span className="font-semibold text-slate-800">AVILANOFA BAGUS BUDI</span>
                      </p>
                    </div>
                  </div>
                  <h1 className="font-display text-3xl md:text-5xl font-semibold text-slate-900 leading-tight text-balance">
                    Structured English Writing Tests With Instant Rubric Scoring
                  </h1>
                  <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
                    Students compose Recount, Narrative, Procedure, Report, and Descriptive texts inside a locked exam workspace. Every submission is graded automatically across structure, language functions, grammar, and sentence construction, with complete Excel scorebooks accessible solely to the teacher admin.
                  </p>
                </div>

                <div className="space-y-4">
                  {authError && (
                    <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                      {authError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => void handleSignIn()}
                      className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {signingIn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <LogIn className="w-4 h-4" />
                      )}
                      Sign In with Google to Continue
                    </button>
                    <span className="text-xs text-slate-500">
                      Students &amp; Teacher Admin ({ADMIN_EMAIL})
                    </span>
                  </div>
                </div>
              </div>

              <div
                id="rubric"
                className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between space-y-6"
              >
                <div className="space-y-4">
                  <h2 className="text-base font-semibold text-slate-900">
                    Automated 4-Dimension Rubric
                  </h2>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Every essay is evaluated against the official rules of the student&apos;s chosen genre.
                  </p>

                  <div className="divide-y divide-slate-100 text-sm">
                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900">Generic Structure</p>
                        <p className="text-xs text-slate-500">Genre stages &amp; organization</p>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {Math.round(RUBRIC_WEIGHTS.genericStructure * 100)}%
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900">Language Functions</p>
                        <p className="text-xs text-slate-500">Purpose, tense &amp; connectives</p>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {Math.round(RUBRIC_WEIGHTS.languageFunction * 100)}%
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900">Grammar Accuracy</p>
                        <p className="text-xs text-slate-500">Verb agreement, articles, forms</p>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {Math.round(RUBRIC_WEIGHTS.grammar * 100)}%
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900">Sentence Structure</p>
                        <p className="text-xs text-slate-500">Clauses, cohesion, mechanics</p>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {Math.round(RUBRIC_WEIGHTS.sentenceStructure * 100)}%
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-3 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>Screen Lock</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>Instant Score</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>Excel Export</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Supported Genres */}
            <section id="genres" className="space-y-5">
              <div className="max-w-2xl">
                <h2 className="font-display text-2xl font-semibold text-slate-900">
                  Five Supported English Text Types
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Students select their assigned genre before entering the locked writing screen.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                {TEXT_TYPES.map((genre) => (
                  <div
                    key={genre.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
                  >
                    <h3 className="text-sm font-semibold text-slate-900">{genre.label}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{genre.purpose}</p>
                    <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                      {genre.genericStructure.join(' · ')}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Lockdown & Admin Security */}
            <section
              id="lockdown"
              className="bg-white border border-slate-200 rounded-xl p-8 grid grid-cols-1 md:grid-cols-2 gap-8"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-slate-900">
                  <Lock className="w-4 h-4 text-blue-700" />
                  <h3 className="text-base font-semibold">Anti-Cheating Exam Lockdown</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  During an active test, fullscreen mode is enforced. Switching browser tabs, exiting fullscreen, resizing into split-screen, right-clicking, and copying or pasting text are blocked and logged automatically.
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-blue-700" />
                  <h3 className="text-base font-semibold">Strict Single-Admin Scorebook</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Students can only submit their work and view their own rubric feedback. Full class scores, violation logs, and one-click Excel (.xlsx) workbook exports are restricted solely to {ADMIN_EMAIL}.
                </p>
              </div>
            </section>
          </div>
        ) : activeView === 'admin' && admin ? (
          <AdminDashboard
            user={user}
            config={examConfig}
            onConfigUpdated={setExamConfig}
          />
        ) : (
          <StudentExamPortal user={user} config={examConfig} />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200 px-6 py-4 text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2">
        <span>
          SMPN 4 · Scripta Assessment · App Developer:{' '}
          <span className="font-semibold text-slate-700">AVILANOFA BAGUS BUDI</span>
        </span>
        <span>
          {user ? `Signed in as ${user.email}` : `Admin access restricted to ${ADMIN_EMAIL}`}
        </span>
      </footer>
    </div>
  );
}

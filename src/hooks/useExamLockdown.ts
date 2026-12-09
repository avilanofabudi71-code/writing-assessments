import { useCallback, useEffect, useRef, useState } from 'react';

interface UseExamLockdownOptions {
  active: boolean;
  strictLockdown: boolean;
  maxViolations: number;
  elapsedSeconds: number;
  onMaxViolationsReached: (finalCount: number, finalLog: string[]) => void;
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useExamLockdown({
  active,
  strictLockdown,
  maxViolations,
  elapsedSeconds,
  onMaxViolationsReached,
}: UseExamLockdownOptions) {
  const [violationCount, setViolationCount] = useState(0);
  const [violationLog, setViolationLog] = useState<string[]>([]);
  const [isLockedOverlayOpen, setIsLockedOverlayOpen] = useState(false);
  const [lockReason, setLockReason] = useState('');
  const [blockedActionNotice, setBlockedActionNotice] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const lastViolationAtRef = useRef<number>(0);
  const initialSizeRef = useRef<{ width: number; height: number } | null>(null);
  const elapsedRef = useRef<number>(elapsedSeconds);
  const countRef = useRef<number>(0);
  const logRef = useRef<string[]>([]);
  const autoTriggeredRef = useRef<boolean>(false);
  const maxViolationsCallbackRef = useRef(onMaxViolationsReached);

  elapsedRef.current = elapsedSeconds;
  maxViolationsCallbackRef.current = onMaxViolationsReached;

  const showBlockedNotice = useCallback((message: string) => {
    setBlockedActionNotice(message);
    window.setTimeout(() => {
      setBlockedActionNotice((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  const recordViolation = useCallback(
    (reason: string, openOverlay: boolean) => {
      if (!active || !strictLockdown || autoTriggeredRef.current) return;

      const now = Date.now();
      if (now - lastViolationAtRef.current < 900) {
        if (openOverlay) {
          setLockReason(reason);
          setIsLockedOverlayOpen(true);
        }
        return;
      }
      lastViolationAtRef.current = now;

      const entry = `${reason} (${formatClock(elapsedRef.current)})`.slice(0, 118);
      const nextCount = countRef.current + 1;
      const nextLog = [...logRef.current, entry].slice(0, 20);

      countRef.current = nextCount;
      logRef.current = nextLog;
      setViolationCount(nextCount);
      setViolationLog(nextLog);

      if (nextCount >= maxViolations) {
        autoTriggeredRef.current = true;
        setIsLockedOverlayOpen(false);
        maxViolationsCallbackRef.current(nextCount, nextLog);
      } else if (openOverlay) {
        setLockReason(reason);
        setIsLockedOverlayOpen(true);
      }
    },
    [active, strictLockdown, maxViolations],
  );

  const requestFullscreenLock = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch {
      // Some embedded preview iframes restrict fullscreen; focus/visibility/split guards remain active
    }
    setIsLockedOverlayOpen(false);
  }, []);

  const exitFullscreenQuietly = useCallback(async () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if already exited
    }
    setIsFullscreen(false);
  }, []);

  const resetLockdown = useCallback(() => {
    countRef.current = 0;
    logRef.current = [];
    autoTriggeredRef.current = false;
    lastViolationAtRef.current = 0;
    initialSizeRef.current = null;
    setViolationCount(0);
    setViolationLog([]);
    setIsLockedOverlayOpen(false);
    setLockReason('');
    setBlockedActionNotice(null);
  }, []);

  useEffect(() => {
    if (!active) return;

    initialSizeRef.current = {
      width: window.innerWidth,
      height: window.innerHeight,
    };
    setIsFullscreen(Boolean(document.fullscreenElement));

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordViolation('Switched browser tab or minimized window', true);
      }
    };

    const handleWindowBlur = () => {
      if (!document.hidden) {
        recordViolation('Left assessment window (focus lost)', true);
      }
    };

    const handleFullscreenChange = () => {
      const fsActive = Boolean(document.fullscreenElement);
      setIsFullscreen(fsActive);
      if (!fsActive && strictLockdown && !autoTriggeredRef.current) {
        recordViolation('Exited fullscreen mode', true);
      }
    };

    const handleResize = () => {
      if (!strictLockdown || !initialSizeRef.current) return;
      const inIframe = window.self !== window.top;
      const widthRatio = window.innerWidth / initialSizeRef.current.width;
      const screenRatio = window.innerWidth / Math.max(window.screen.availWidth, 1);

      if ((!inIframe && screenRatio < 0.85) || widthRatio < 0.82) {
        recordViolation('Window resized / split-screen detected', true);
      }
    };

    const handleClipboardBlock = (e: ClipboardEvent) => {
      e.preventDefault();
      showBlockedNotice('Copy, cut, and paste are disabled during the assessment.');
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      showBlockedNotice('Right-click menu is disabled during the assessment.');
    };

    const handleDragDrop = (e: DragEvent) => {
      e.preventDefault();
      showBlockedNotice('Drag and drop is disabled during the assessment.');
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'F12') {
        e.preventDefault();
        showBlockedNotice('Developer shortcuts are disabled during the assessment.');
        return;
      }

      if (mod && ['c', 'v', 'x', 'p', 's', 'u'].includes(key)) {
        e.preventDefault();
        showBlockedNotice(`Shortcut (${e.ctrlKey ? 'Ctrl' : 'Cmd'}+${key.toUpperCase()}) is disabled during the assessment.`);
        return;
      }

      if (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) {
        e.preventDefault();
        showBlockedNotice('Browser tools shortcuts are disabled during the assessment.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('resize', handleResize);
    document.addEventListener('copy', handleClipboardBlock);
    document.addEventListener('cut', handleClipboardBlock);
    document.addEventListener('paste', handleClipboardBlock);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('dragstart', handleDragDrop);
    document.addEventListener('drop', handleDragDrop);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('copy', handleClipboardBlock);
      document.removeEventListener('cut', handleClipboardBlock);
      document.removeEventListener('paste', handleClipboardBlock);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('dragstart', handleDragDrop);
      document.removeEventListener('drop', handleDragDrop);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [active, strictLockdown, recordViolation, showBlockedNotice]);

  return {
    violationCount,
    violationLog,
    isLockedOverlayOpen,
    lockReason,
    blockedActionNotice,
    isFullscreen,
    requestFullscreenLock,
    exitFullscreenQuietly,
    resetLockdown,
    showBlockedNotice,
  };
}

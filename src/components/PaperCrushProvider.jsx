// src/components/PaperCrushProvider.jsx
import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';

const PaperCrushContext = createContext({
  triggerCrush: () => {},
  prepareCrushFromTrigger: () => null,
  commitPreparedCrush: () => {},
  activeCrushes: [],
});

export function usePaperCrushDelete() {
  return useContext(PaperCrushContext);
}

function getPreferredReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resolveSourceElement(triggerEl) {
  if (!triggerEl) return null;
  return (
    triggerEl.closest?.('[data-crush-source]') ||
    triggerEl.closest?.('tr') ||
    triggerEl.closest?.('li') ||
    triggerEl.closest?.('[role="listitem"]') ||
    triggerEl.parentElement
  );
}

function pulseTargetButton(targetEl) {
  if (!targetEl || typeof targetEl.classList === 'undefined') return;
  targetEl.classList.add('scale-110', 'transition-transform');
  setTimeout(() => {
    targetEl.classList?.remove('scale-110');
  }, 180);
}

export function PaperCrushProvider({ children }) {
  const [activeCrushes, setActiveCrushes] = useState([]);
  const seqRef = useRef(0);

  const spawnCrush = useCallback(({ sourceRect, targetRect, previewTitle = '', targetEl = null }) => {
    if (getPreferredReducedMotion()) {
      pulseTargetButton(targetEl);
      return;
    }

    const sRect = sourceRect || {
      left: 120,
      top: 120,
      width: 240,
      height: 56,
    };
    const tRect = targetRect || {
      left: sRect.left + sRect.width - 24,
      top: sRect.top + sRect.height / 2,
      width: 24,
      height: 24,
    };

    const sourceCenterX = sRect.left + sRect.width / 2;
    const sourceCenterY = sRect.top + sRect.height / 2;
    const targetCenterX = tRect.left + tRect.width / 2;
    const targetCenterY = tRect.top + tRect.height / 2;

    const dx = Math.round(targetCenterX - sourceCenterX);
    const dy = Math.round(targetCenterY - sourceCenterY);

    seqRef.current += 1;
    const id = `crush-${Date.now()}-${seqRef.current}`;

    setActiveCrushes((prev) => [
      ...prev,
      {
        id,
        left: sRect.left,
        top: sRect.top,
        width: Math.max(80, Math.min(560, sRect.width || 240)),
        height: Math.max(40, Math.min(220, sRect.height || 56)),
        dx,
        dy,
        previewTitle,
      },
    ]);

    setTimeout(() => {
      pulseTargetButton(targetEl);
    }, 420);

    setTimeout(() => {
      setActiveCrushes((prev) => prev.filter((c) => c.id !== id));
    }, 560);
  }, []);

  const triggerCrush = useCallback(
    ({ sourceEl = null, targetEl = null, previewTitle = '' } = {}) => {
      const resolvedSource = sourceEl || resolveSourceElement(targetEl);
      const sourceRect = resolvedSource?.getBoundingClientRect?.();
      const targetRect = targetEl?.getBoundingClientRect?.();
      spawnCrush({ sourceRect, targetRect, previewTitle, targetEl });
    },
    [spawnCrush]
  );

  const prepareCrushFromTrigger = useCallback((triggerEl, previewTitle = '') => {
    if (!triggerEl) return null;
    const sourceEl = resolveSourceElement(triggerEl);
    return {
      sourceRect: sourceEl?.getBoundingClientRect?.() || null,
      targetRect: triggerEl?.getBoundingClientRect?.() || null,
      previewTitle,
      targetEl: triggerEl,
    };
  }, []);

  const commitPreparedCrush = useCallback(
    (prepared) => {
      if (!prepared) return;
      spawnCrush(prepared);
    },
    [spawnCrush]
  );

  const portalHost = typeof document !== 'undefined' ? document.body : null;

  const overlay = (
    <div
      data-testid="paper-crush-portal"
      aria-hidden="true"
      className="fixed inset-0 z-[95] pointer-events-none overflow-hidden"
    >
      {activeCrushes.map((c) => (
        <div
          key={c.id}
          data-testid="paper-crush-instance"
          style={{
            left: `${c.left}px`,
            top: `${c.top}px`,
            width: `${c.width}px`,
            height: `${c.height}px`,
            '--dx': `${c.dx}px`,
            '--dy': `${c.dy}px`,
          }}
          className="fixed animate-paper-crush flex items-center justify-center rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700 shadow-2xl px-4 overflow-hidden"
        >
          {/* Cross-fading Card Preview */}
          <div className="w-full truncate text-xs font-bold text-slate-700 dark:text-slate-200 opacity-80">
            {c.previewTitle || 'Removing item...'}
          </div>

          {/* Faceted Crumpled Paper SVG Ball */}
          <svg
            viewBox="0 0 64 64"
            className="absolute w-10 h-10 animate-paper-ball drop-shadow-md text-slate-100 dark:text-slate-700"
          >
            <polygon
              points="18,8 44,10 56,28 48,52 20,56 8,36"
              fill="currentColor"
              stroke="#64748b"
              strokeWidth="2"
            />
            <polyline
              points="18,8 30,28 56,28"
              fill="none"
              stroke="#94a3b8"
              strokeWidth="1.5"
            />
            <polyline
              points="8,36 30,28 48,52"
              fill="none"
              stroke="#94a3b8"
              strokeWidth="1.5"
            />
            <line
              x1="30"
              y1="28"
              x2="20"
              y2="56"
              stroke="#94a3b8"
              strokeWidth="1.5"
            />
          </svg>
        </div>
      ))}
    </div>
  );

  return (
    <PaperCrushContext.Provider
      value={{
        triggerCrush,
        prepareCrushFromTrigger,
        commitPreparedCrush,
        activeCrushes,
      }}
    >
      {children}
      {portalHost ? createPortal(overlay, portalHost) : overlay}
    </PaperCrushContext.Provider>
  );
}

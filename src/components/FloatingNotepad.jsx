// src/components/FloatingNotepad.jsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  FileText,
  Clock,
  Minus,
  Maximize2,
  Copy,
  Check,
  Download,
  Sparkles,
  GripHorizontal,
  Eye,
  Edit3,
  X,
  Sliders,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  executeAiAction,
  MAX_ACADEMIC_CHARS,
  validateAcademicText,
} from '../services/aiClient';

export default function FloatingNotepad({
  isOpen,
  onClose,
  currentVideoTime,
  formatTime,
  onJumpToTime,
  activeVideoTitle,
  onAiStateUpdate,
  theme = 'light',
}) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [opacity, setOpacity] = useState(80); // 5% to 95%
  const [notes, setNotes] = useState(`# Module 4: Neural Network Optimization Notes

## Key Concepts & Timestamps:
- [03:15] Gradient descent struggles in ill-conditioned quadratic ravines; eigenvalues of the Hessian determine oscillation frequency.
- [06:40] Vectorized chain rule requires keeping track of tensor contraction indices.
- [08:42] Weight decay effectively applies an L2 penalty to keep weights within a stable hypersphere.

## Review Reminders:
- Revisit SQL Left vs. Inner Joins before Friday's assessment.`);

  const [activeTab, setActiveTab] = useState('edit'); // 'edit' | 'preview'
  const [copied, setCopied] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isPolishing, setIsPolishing] = useState(false);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [isOverVideo, setIsOverVideo] = useState(false);

  // Dragging state
  const [position, setPosition] = useState({
    x: typeof window !== 'undefined' ? Math.max(20, window.innerWidth - 460) : 600,
    y: 100,
  });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef(null);
  const startDragOffset = useRef({ x: 0, y: 0 });

  // Smart Video Player Overlap Detection (>= 30% overlap)
  const checkVideoOverlap = useCallback(() => {
    const notepadEl = dragRef.current;
    const videoEl = document.getElementById('cogniar-video-player');
    if (!notepadEl || !videoEl) {
      setIsOverVideo(false);
      return;
    }

    const nRect = notepadEl.getBoundingClientRect();
    const vRect = videoEl.getBoundingClientRect();
    const nArea = nRect.width * nRect.height;
    if (nArea <= 0) {
      setIsOverVideo(false);
      return;
    }

    const xOverlap = Math.max(0, Math.min(nRect.right, vRect.right) - Math.max(nRect.left, vRect.left));
    const yOverlap = Math.max(0, Math.min(nRect.bottom, vRect.bottom) - Math.max(nRect.top, vRect.top));
    const overlapRatio = (xOverlap * yOverlap) / nArea;
    setIsOverVideo(overlapRatio >= 0.3);
  }, []);

  useEffect(() => {
    checkVideoOverlap();
  }, [position, isMinimized, isOpen, theme, checkVideoOverlap]);

  useEffect(() => {
    const handleResizeOrScroll = () => {
      setPosition((prev) => ({
        x: Math.min(prev.x, Math.max(20, window.innerWidth - 380)),
        y: Math.min(prev.y, Math.max(80, window.innerHeight - 200)),
      }));
      checkVideoOverlap();
    };
    window.addEventListener('resize', handleResizeOrScroll);
    window.addEventListener('scroll', handleResizeOrScroll, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResizeOrScroll);
      window.removeEventListener('scroll', handleResizeOrScroll);
    };
  }, [checkVideoOverlap]);

  const handleMouseDown = (e) => {
    if (e.target.closest('button') || e.target.closest('input')) return;
    setIsDragging(true);
    startDragOffset.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDragging) return;
      const newX = Math.max(10, Math.min(window.innerWidth - 360, e.clientX - startDragOffset.current.x));
      const newY = Math.max(70, Math.min(window.innerHeight - 100, e.clientY - startDragOffset.current.y));
      setPosition({ x: newX, y: newY });
    };
    const handleMouseUp = () => setIsDragging(false);

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  const handleNotesChange = (val) => {
    if (val.length > MAX_ACADEMIC_CHARS) {
      setGuardrailAlert('Only educational coursework text is permitted (max 3,000 chars).');
      setNotes(val.slice(0, MAX_ACADEMIC_CHARS));
      return;
    }
    const check = validateAcademicText(val);
    if (!check.valid && check.guardrailTriggered) {
      setGuardrailAlert(check.reason);
    } else {
      setGuardrailAlert(null);
    }
    setNotes(val);
  };

  const handlePolishNotes = async () => {
    setIsPolishing(true);
    setGuardrailAlert(null);
    const result = await executeAiAction('notepad_polish', {
      notes,
      topic: activeVideoTitle || 'Lecture Notes',
    });
    setIsPolishing(false);

    if (result?.quota && onAiStateUpdate) {
      onAiStateUpdate({
        tier: result.tier,
        tierLabel: result.tierLabel,
        quota: result.quota,
      });
    }

    if (result?.blocked) {
      setGuardrailAlert(
        result.reason || 'Only educational coursework text is permitted (max 3,000 chars).'
      );
      return;
    }

    if (result?.polishedNotes) {
      setNotes(result.polishedNotes.slice(0, MAX_ACADEMIC_CHARS));
    }
  };

  const handlePinTimestamp = () => {
    const timeFormatted = formatTime(currentVideoTime);
    const pinString = `\n- [${timeFormatted}] Note at ${timeFormatted}: `;
    handleNotesChange(notes + pinString);
    if (isMinimized) setIsMinimized(false);
  };

  const parseSecondsFromTimestamp = (timestampStr) => {
    const parts = timestampStr.split(':').map(Number);
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  };

  const handleCopyNotes = () => {
    navigator.clipboard.writeText(notes);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadNotes = () => {
    const blob = new Blob([notes], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Cogniar_Notes_${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  // Smooth 5%–20% Translucent-to-Transparent Interpolation & Opposite-Contrast Engine
  const alpha = opacity / 100;
  const blurPx = opacity >= 20 ? 12 : opacity <= 5 ? 0 : ((opacity - 5) / 15) * 12;
  const frameFactor = opacity >= 20 ? 1 : opacity <= 5 ? 0 : (opacity - 5) / 15;
  const useDarkSurface = theme === 'dark' || isOverVideo;

  const bgColor = useDarkSurface
    ? `rgba(15, 23, 42, ${alpha})`
    : `rgba(255, 255, 255, ${alpha})`;

  const borderColor = useDarkSurface
    ? `rgba(148, 163, 184, ${0.28 * frameFactor})`
    : `rgba(203, 213, 225, ${0.85 * frameFactor})`;

  const boxShadow =
    frameFactor === 0
      ? 'none'
      : `0 20px 25px -5px rgba(0, 0, 0, ${0.18 * frameFactor}), 0 8px 10px -6px rgba(0, 0, 0, ${
          0.1 * frameFactor
        })`;

  const textColor = useDarkSurface ? '#FFFFFF' : '#09090B';
  const mutedTextClass = useDarkSurface ? 'text-slate-300' : 'text-slate-600';
  const textShadowClass =
    isOverVideo || opacity < 25 ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]' : '';

  const headerBg = useDarkSurface
    ? `rgba(15, 23, 42, ${Math.min(0.95, alpha * 0.85)})`
    : `rgba(248, 250, 252, ${Math.min(0.95, alpha * 0.9)})`;

  const renderPreviewWithClickableTimestamps = (text) => {
    const regex = /\[(\d{1,2}:\d{2})\]/g;
    const parts = [];
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const matchIndex = match.index;
      if (matchIndex > lastIndex) {
        parts.push(text.substring(lastIndex, matchIndex));
      }
      const timeStr = match[1];
      const seconds = parseSecondsFromTimestamp(timeStr);
      parts.push(
        <button
          key={`ts-${matchIndex}`}
          type="button"
          onClick={() => onJumpToTime(seconds)}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-500 dark:text-indigo-300 font-mono text-xs font-bold transition-colors cursor-pointer border border-indigo-400/30"
          title={`Jump video to ${timeStr}`}
        >
          <Clock className="w-3 h-3 mr-1 inline" />
          [{timeStr}]
        </button>
      );
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex));
    }

    return (
      <div
        style={{ color: textColor }}
        className={`whitespace-pre-wrap font-sans text-xs sm:text-sm leading-relaxed ${textShadowClass}`}
      >
        {parts}
      </div>
    );
  };

  return (
    <div
      ref={dragRef}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        backgroundColor: bgColor,
        backdropFilter: `blur(${blurPx.toFixed(1)}px)`,
        WebkitBackdropFilter: `blur(${blurPx.toFixed(1)}px)`,
        borderColor,
        boxShadow,
        color: textColor,
        transition:
          'background-color 250ms ease, backdrop-filter 250ms ease, border-color 250ms ease, box-shadow 250ms ease, color 200ms ease',
      }}
      className={`fixed z-50 rounded-2xl border flex flex-col overflow-hidden ${
        isMinimized ? 'w-80 h-14' : 'w-[90vw] sm:w-[440px] h-[520px]'
      }`}
    >
      {/* Header / Drag Handle */}
      <div
        onMouseDown={handleMouseDown}
        style={{
          backgroundColor: headerBg,
          borderColor,
          transition: 'background-color 250ms ease, border-color 250ms ease',
        }}
        className="flex items-center justify-between px-3.5 py-2.5 border-b cursor-move select-none"
      >
        <div className="flex items-center space-x-2">
          <GripHorizontal className={`w-4 h-4 ${mutedTextClass}`} />
          <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
            <FileText className="w-3.5 h-3.5" />
          </div>
          <span className={`text-xs font-bold tracking-tight ${textShadowClass}`}>
            Study Notepad
          </span>
        </div>

        <div className="flex items-center space-x-1">
          <button
            type="button"
            onClick={handlePinTimestamp}
            title={`Pin video timestamp [${formatTime(currentVideoTime)}]`}
            className="flex items-center space-x-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
          >
            <Clock className="w-3 h-3" />
            <span>+ Pin [{formatTime(currentVideoTime)}]</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(!showSettings)}
            title="Adjust glass opacity (5% - 95%)"
            className={`p-1 rounded-lg hover:bg-slate-500/20 transition-colors cursor-pointer ${mutedTextClass}`}
          >
            <Sliders className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsMinimized(!isMinimized)}
            className={`p-1 rounded-lg hover:bg-slate-500/20 transition-colors cursor-pointer ${mutedTextClass}`}
            title={isMinimized ? 'Expand Notepad' : 'Minimize'}
          >
            {isMinimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className={`p-1 rounded-lg hover:text-red-500 hover:bg-red-500/15 transition-colors cursor-pointer ${mutedTextClass}`}
            title="Close Notepad"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Opacity Slider Panel (5% to 95%) */}
      {showSettings && !isMinimized && (
        <div
          style={{ borderColor }}
          className="px-4 py-2.5 border-b flex items-center justify-between text-xs"
        >
          <div className="flex items-center space-x-2">
            <span className={`font-semibold ${textShadowClass}`}>Opacity:</span>
            <input
              type="range"
              min="5"
              max="95"
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              className="w-36 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
            />
          </div>
          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-500/15">
            {opacity}%
          </span>
        </div>
      )}

      {/* Minimized view indicator */}
      {isMinimized && (
        <div className={`px-3 py-1 flex items-center justify-between text-xs ${mutedTextClass}`}>
          <span className="truncate max-w-[180px] text-[11px]">
            {activeVideoTitle || 'Module 4'}
          </span>
          <span className="text-[10px] font-mono font-bold">
            [{formatTime(currentVideoTime)}]
          </span>
        </div>
      )}

      {/* Main Expanded Body */}
      {!isMinimized && (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Sub Toolbar */}
          <div
            style={{ borderColor }}
            className="flex items-center justify-between px-3 py-1.5 border-b text-xs"
          >
            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={() => setActiveTab('edit')}
                className={`flex items-center space-x-1 px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  activeTab === 'edit'
                    ? 'bg-indigo-600 text-white'
                    : `${mutedTextClass} hover:bg-slate-500/15`
                }`}
              >
                <Edit3 className="w-3 h-3" />
                <span>Editor</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`flex items-center space-x-1 px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  activeTab === 'preview'
                    ? 'bg-indigo-600 text-white'
                    : `${mutedTextClass} hover:bg-slate-500/15`
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Links</span>
              </button>
            </div>

            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={handlePolishNotes}
                disabled={isPolishing}
                className="flex items-center space-x-1 px-2 py-1 rounded-md bg-indigo-500/15 hover:bg-indigo-500/25 font-bold text-[11px] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {isPolishing ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                <span>{isPolishing ? 'Polishing...' : 'Polish Notes'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyNotes}
                title="Copy notes"
                className={`p-1 rounded hover:bg-slate-500/15 transition-colors cursor-pointer ${mutedTextClass}`}
              >
                {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              </button>

              <button
                type="button"
                onClick={handleDownloadNotes}
                title="Download Markdown"
                className={`p-1 rounded hover:bg-slate-500/15 transition-colors cursor-pointer ${mutedTextClass}`}
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Guardrail Alert Banner */}
          {guardrailAlert && (
            <div className="px-3 py-2 bg-amber-500/20 border-b border-amber-400/40 flex items-start space-x-2 text-[11px]">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
              <span className="font-semibold flex-1">{guardrailAlert}</span>
              <button
                type="button"
                onClick={() => setGuardrailAlert(null)}
                className="font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Text Area or Interactive Timestamp Preview */}
          <div className="flex-1 p-3.5 overflow-y-auto">
            {activeTab === 'edit' ? (
              <textarea
                value={notes}
                onChange={(e) => handleNotesChange(e.target.value)}
                style={{ color: textColor }}
                placeholder="Write study notes here... Click [+ Pin] to insert video timestamps."
                className={`w-full h-full bg-transparent text-xs sm:text-sm font-mono leading-relaxed outline-none resize-none placeholder:opacity-60 ${textShadowClass}`}
              />
            ) : (
              <div className="h-full">
                {renderPreviewWithClickableTimestamps(notes)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

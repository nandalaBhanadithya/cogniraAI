// src/components/FloatingNotepad.jsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Clock,
  Minus,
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
  PenLine,
  PenTool,
  Trash2,
  BookmarkPlus,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  executeAiAction,
  MAX_ACADEMIC_CHARS,
  validateAcademicText,
} from '../services/aiClient';
import { DEFAULT_STUDENT_ID } from '../services/dbClient';
import { getLectureNote, saveLectureNote } from '../services/theaterSync';
import CrushDeleteButton from './CrushDeleteButton';

const BUBBLE_SIZE = 44;
const SAFE_MARGIN = 20;

export default function FloatingNotepad({
  isOpen,
  onClose,
  onRequestOpen,
  currentVideoTime,
  formatTime,
  onJumpToTime,
  activeVideoTitle,
  activeOriginContext = null,
  originRect = null,
  originId = null,
  onDraftStateChange,
  onSaveNoteToDrawer,
  onSavedNote = null,
  onAiStateUpdate,
  theme = 'light',
  fullscreenHostEl = null,
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  lectureId = 'general',
  docked = false,
  compactDocked = false,
  showTimestampAction = true,
  onToggleDocked = null,
  onDraggingChange = null,
  appendQuoteRequest = null,
  disableBubbleTrigger = false,
}) {
  const [isBubble, setIsBubble] = useState(false);
  const [opacity, setOpacity] = useState(80); // 5% to 95%
  const [notes, setNotes] = useState('');

  const [activeTab, setActiveTab] = useState('edit'); // 'edit' | 'preview'
  const [copied, setCopied] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isPolishing, setIsPolishing] = useState(false);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [isOverVideo, setIsOverVideo] = useState(false);
  const [autoCollapseIdle, setAutoCollapseIdle] = useState(false);

  // Stylus / Pen Ink Canvas State
  const [stylusMode, setStylusMode] = useState(false);
  const [inkColor, setInkColor] = useState('adaptive'); // 'adaptive' | '#4f46e5' | '#e11d48'
  const [strokeWidth, setStrokeWidth] = useState(2.5);
  const [strokes, setStrokes] = useState([]);
  const [capturedOrigin, setCapturedOrigin] = useState(null);
  const canvasRef = useRef(null);
  const activeStrokeRef = useRef(null);
  const isDrawingRef = useRef(false);

  // Expanded panel position & size
  const [position, setPosition] = useState({
    x: typeof window !== 'undefined' ? Math.max(20, window.innerWidth - 460) : 600,
    y: 100,
  });
  const [panelSize, setPanelSize] = useState({ width: 440, height: 540 });
  const resizeStateRef = useRef(null);

  // Bubble dot position + snapping state
  const [bubblePos, setBubblePos] = useState({
    x: typeof window !== 'undefined' ? window.innerWidth - BUBBLE_SIZE - SAFE_MARGIN : 600,
    y: typeof window !== 'undefined' ? window.innerHeight - BUBBLE_SIZE - SAFE_MARGIN : 500,
  });
  const [isSnapping, setIsSnapping] = useState(false);

  const [isDraggingPanel, setIsDraggingPanel] = useState(false);
  const [isDraggingBubble, setIsDraggingBubble] = useState(false);
  const dragRef = useRef(null);
  const startDragOffset = useRef({ x: 0, y: 0 });
  const bubbleStartClient = useRef({ x: 0, y: 0 });
  const bubbleMovedRef = useRef(false);
  const lastActivityRef = useRef(Date.now());
  const scopeStateRef = useRef({
    userId,
    courseId,
    lectureId,
    notes: '',
    strokes: [],
    dirty: false,
  });

  useEffect(() => {
    scopeStateRef.current.notes = notes;
    scopeStateRef.current.strokes = strokes;
  }, [notes, strokes]);

  // Strict per-lecture isolation: flush outgoing edits, reset buffer, load incoming scope
  useEffect(() => {
    const prev = scopeStateRef.current;
    const scopeChanged =
      prev.userId !== userId ||
      prev.courseId !== courseId ||
      prev.lectureId !== lectureId;

    if (scopeChanged && prev.dirty) {
      saveLectureNote({
        userId: prev.userId || DEFAULT_STUDENT_ID,
        courseId: prev.courseId || 'general',
        lectureId: prev.lectureId || 'general',
        title: activeVideoTitle || 'Lecture Note',
        content: prev.notes,
        strokesJson: prev.strokes,
        timestampLabel: formatTime ? formatTime(currentVideoTime) : '00:00',
      }).catch(() => {});
    }

    scopeStateRef.current = {
      userId,
      courseId,
      lectureId,
      notes: '',
      strokes: [],
      dirty: false,
    };
    setNotes('');
    setStrokes([]);
    setGuardrailAlert(null);

    let active = true;
    getLectureNote({
      userId: userId || DEFAULT_STUDENT_ID,
      courseId: courseId || 'general',
      lectureId: lectureId || 'general',
    })
      .then((record) => {
        if (!active || scopeStateRef.current.dirty) return;
        const nextNotes = record?.content ?? '';
        const nextStrokes = Array.isArray(record?.strokesJson) ? record.strokesJson : [];
        scopeStateRef.current.notes = nextNotes;
        scopeStateRef.current.strokes = nextStrokes;
        scopeStateRef.current.dirty = false;
        setNotes(nextNotes);
        setStrokes(nextStrokes);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [userId, courseId, lectureId]);

  const recordActivity = () => {
    lastActivityRef.current = Date.now();
  };

  const captureOriginIfNeeded = useCallback(() => {
    if (!capturedOrigin && activeOriginContext) {
      setCapturedOrigin({ ...activeOriginContext });
    }
  }, [capturedOrigin, activeOriginContext]);

  useEffect(() => {
    if (!autoCollapseIdle || isBubble || !isOpen) return;
    const timer = setInterval(() => {
      if (Date.now() - lastActivityRef.current >= 15000) {
        setIsBubble(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [autoCollapseIdle, isBubble, isOpen]);

  const snapToNearestCorner = useCallback(
    (rawX, rawY) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const topSafe = fullscreenHostEl ? SAFE_MARGIN : 80;
      const corners = [
        { x: SAFE_MARGIN, y: topSafe },
        { x: vw - BUBBLE_SIZE - SAFE_MARGIN, y: topSafe },
        { x: SAFE_MARGIN, y: vh - BUBBLE_SIZE - SAFE_MARGIN },
        { x: vw - BUBBLE_SIZE - SAFE_MARGIN, y: vh - BUBBLE_SIZE - SAFE_MARGIN },
      ];

      let best = corners[0];
      let bestDist = Infinity;
      for (const c of corners) {
        const d = Math.hypot(rawX - c.x, rawY - c.y);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      setIsSnapping(true);
      setBubblePos(best);
      setTimeout(() => setIsSnapping(false), 320);
    },
    [fullscreenHostEl]
  );

  const checkVideoOverlap = useCallback(() => {
    if (fullscreenHostEl) {
      setIsOverVideo(true);
      return;
    }
    const notepadEl = dragRef.current;
    const videoEl = document.getElementById('cogniraai-video-player');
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
  }, [fullscreenHostEl]);

  useEffect(() => {
    checkVideoOverlap();
  }, [position, isBubble, isOpen, theme, fullscreenHostEl, checkVideoOverlap]);

  useEffect(() => {
    const handleResizeOrScroll = () => {
      const maxW = Math.max(300, Math.floor(window.innerWidth * 0.9));
      const maxH = Math.max(260, Math.floor(window.innerHeight * 0.82));
      setPanelSize((prev) => ({
        width: Math.max(300, Math.min(prev.width, maxW)),
        height: Math.max(260, Math.min(prev.height, maxH)),
      }));
      setPosition((prev) => ({
        x: Math.max(12, Math.min(prev.x, Math.max(12, window.innerWidth - 320))),
        y: Math.max(12, Math.min(prev.y, Math.max(12, window.innerHeight - 200))),
      }));
      setBubblePos((prev) => ({
        x: Math.min(prev.x, window.innerWidth - BUBBLE_SIZE - SAFE_MARGIN),
        y: Math.min(prev.y, window.innerHeight - BUBBLE_SIZE - SAFE_MARGIN),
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

  const startPanelResize = (edge) => (e) => {
    if (isDockedInline) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = panelSize.width;
    const startH = panelSize.height;
    resizeStateRef.current = { edge };

    const onMove = (ev) => {
      const maxW = Math.max(300, Math.floor(window.innerWidth * 0.9) - position.x);
      const maxH = Math.max(260, Math.floor(window.innerHeight * 0.82));
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      setPanelSize((prev) => ({
        width:
          edge === 'right' || edge === 'corner'
            ? Math.max(300, Math.min(Math.floor(window.innerWidth * 0.9), maxW, startW + dx))
            : prev.width,
        height:
          edge === 'bottom' || edge === 'corner'
            ? Math.max(260, Math.min(maxH, startH + dy))
            : prev.height,
      }));
    };

    const onUp = () => {
      resizeStateRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Redraw ink strokes on canvas
  const useDarkSurface = theme === 'dark' || isOverVideo;
  const resolvedAdaptiveInk = useDarkSurface ? '#F8FAFC' : '#09090B';

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const all = activeStrokeRef.current ? [...strokes, activeStrokeRef.current] : strokes;
    for (const stroke of all) {
      if (!stroke.points || stroke.points.length < 2) continue;
      ctx.strokeStyle = stroke.color === 'adaptive' ? resolvedAdaptiveInk : stroke.color;
      for (let i = 1; i < stroke.points.length; i++) {
        const p0 = stroke.points[i - 1];
        const p1 = stroke.points[i];
        const pressureFactor = p1.isPen ? 0.5 + (p1.pressure || 0.5) : 1;
        ctx.lineWidth = (stroke.width || 2.5) * pressureFactor;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }
  }, [strokes, resolvedAdaptiveInk]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas, isBubble, activeTab]);

  // Pointer Events for Stylus & Mouse Ink
  const getCanvasPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, pressure: 0.5, isPen: false };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      pressure: typeof e.pressure === 'number' && e.pressure > 0 ? e.pressure : 0.5,
      isPen: e.pointerType === 'pen',
    };
  };

  const handleCanvasPointerDown = (e) => {
    if (!stylusMode && e.pointerType !== 'pen') return;
    e.preventDefault();
    recordActivity();
    captureOriginIfNeeded();
    isDrawingRef.current = true;
    const pt = getCanvasPoint(e);
    activeStrokeRef.current = {
      color: inkColor,
      width: strokeWidth,
      points: [pt],
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleCanvasPointerMove = (e) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getCanvasPoint(e);
    activeStrokeRef.current.points.push(pt);
    redrawCanvas();
  };

  const handleCanvasPointerUp = (e) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (finished.points.length > 1) {
      scopeStateRef.current.dirty = true;
      setStrokes((prev) => [...prev, finished]);
    }
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  // Expanded panel drag handlers
  const handlePanelMouseDown = (e) => {
    if (e.target.closest('button') || e.target.closest('input')) return;
    recordActivity();
    setIsDraggingPanel(true);
    startDragOffset.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };
  };

  useEffect(() => {
    onDraggingChange?.(isDraggingPanel);
  }, [isDraggingPanel, onDraggingChange]);

  useEffect(() => {
    if (!appendQuoteRequest?.text) return;
    setNotes((prev) => {
      const next = prev ? `${prev}\n${appendQuoteRequest.text}` : appendQuoteRequest.text;
      return next.slice(0, MAX_ACADEMIC_CHARS);
    });
    setIsBubble(false);
  }, [appendQuoteRequest?.id]);

  useEffect(() => {
    if (!isDraggingPanel) return;
    const handleMove = (e) => {
      const topMin = fullscreenHostEl ? 12 : 70;
      const newX = Math.max(10, Math.min(window.innerWidth - 360, e.clientX - startDragOffset.current.x));
      const newY = Math.max(topMin, Math.min(window.innerHeight - 100, e.clientY - startDragOffset.current.y));
      setPosition({ x: newX, y: newY });
    };
    const handleUp = () => setIsDraggingPanel(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isDraggingPanel, fullscreenHostEl]);

  // Bubble dot pointer drag + 4-corner magnetic snap handlers
  const handleBubblePointerDown = (e) => {
    e.preventDefault();
    setIsSnapping(false);
    setIsDraggingBubble(true);
    bubbleMovedRef.current = false;
    bubbleStartClient.current = { x: e.clientX, y: e.clientY };
    startDragOffset.current = {
      x: e.clientX - bubblePos.x,
      y: e.clientY - bubblePos.y,
    };
  };

  useEffect(() => {
    if (!isDraggingBubble) return;
    const handlePointerMove = (e) => {
      const dist = Math.hypot(
        e.clientX - bubbleStartClient.current.x,
        e.clientY - bubbleStartClient.current.y
      );
      if (dist > 6) bubbleMovedRef.current = true;
      const newX = Math.max(
        SAFE_MARGIN,
        Math.min(window.innerWidth - BUBBLE_SIZE - SAFE_MARGIN, e.clientX - startDragOffset.current.x)
      );
      const newY = Math.max(
        SAFE_MARGIN,
        Math.min(window.innerHeight - BUBBLE_SIZE - SAFE_MARGIN, e.clientY - startDragOffset.current.y)
      );
      setBubblePos({ x: newX, y: newY });
    };

    const handlePointerUp = (e) => {
      setIsDraggingBubble(false);
      if (!bubbleMovedRef.current) {
        const panelW = Math.min(440, window.innerWidth * 0.9);
        const panelH = 540;
        const expandX = Math.max(
          16,
          Math.min(
            window.innerWidth - panelW - 16,
            bubblePos.x > window.innerWidth / 2 ? bubblePos.x - panelW + BUBBLE_SIZE : bubblePos.x
          )
        );
        const topMin = fullscreenHostEl ? 16 : 76;
        const expandY = Math.max(
          topMin,
          Math.min(
            window.innerHeight - panelH - 16,
            bubblePos.y > window.innerHeight / 2 ? bubblePos.y - panelH + BUBBLE_SIZE : bubblePos.y
          )
        );
        setPosition({ x: expandX, y: expandY });
        setIsBubble(false);
        onRequestOpen?.();
        recordActivity();
      } else {
        const finalX = Math.max(
          SAFE_MARGIN,
          Math.min(window.innerWidth - BUBBLE_SIZE - SAFE_MARGIN, e.clientX - startDragOffset.current.x)
        );
        const finalY = Math.max(
          SAFE_MARGIN,
          Math.min(window.innerHeight - BUBBLE_SIZE - SAFE_MARGIN, e.clientY - startDragOffset.current.y)
        );
        snapToNearestCorner(finalX, finalY);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isDraggingBubble, bubblePos, fullscreenHostEl, snapToNearestCorner]);

  const isFullscreenVideo = Boolean(fullscreenHostEl);

  // Sync bubble lifecycle strictly to Fullscreen Video Mode
  useEffect(() => {
    if (fullscreenHostEl && !disableBubbleTrigger) {
      setIsBubble(true);
    } else {
      setIsBubble(false);
    }
  }, [fullscreenHostEl, disableBubbleTrigger]);

  // Anchor expanded panel position near originRect when opened outside fullscreen
  useEffect(() => {
    if (!isOpen || fullscreenHostEl || !originRect || typeof window === 'undefined') return;
    const panelW = Math.min(440, window.innerWidth * 0.9);
    const panelH = 540;
    const targetX = Math.max(
      16,
      Math.min(window.innerWidth - panelW - 16, originRect.right - panelW)
    );
    const targetY = Math.max(
      64,
      Math.min(window.innerHeight - panelH - 16, originRect.bottom + 10)
    );
    setPosition({ x: targetX, y: targetY });
  }, [isOpen, originRect, originId, fullscreenHostEl]);

  // Notify parent when draft notes/strokes exist
  useEffect(() => {
    onDraftStateChange?.(Boolean(notes?.trim() || strokes.length > 0));
  }, [notes, strokes.length, onDraftStateChange]);

  const handleMinimizeToBubble = () => {
    if (isFullscreenVideo && !disableBubbleTrigger) {
      setIsBubble(true);
      snapToNearestCorner(position.x, position.y);
      return;
    }
    onDraftStateChange?.(Boolean(notes?.trim() || strokes.length > 0));
    onClose?.();
  };

  const handleNotesChange = (val) => {
    recordActivity();
    captureOriginIfNeeded();
    scopeStateRef.current.dirty = true;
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
    recordActivity();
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
    recordActivity();
    captureOriginIfNeeded();
    const timeFormatted = formatTime(currentVideoTime);
    const pinString = `\n- [${timeFormatted}] Note at ${timeFormatted}: `;
    handleNotesChange(notes + pinString);
    if (isBubble) setIsBubble(false);
  };

  const handleSaveToDrawer = async () => {
    const tsMatches = Array.from(notes.matchAll(/\[(\d{1,2}:\d{2})\]/g)).map((m) => m[1]);
    const origin = capturedOrigin || activeOriginContext || {
      sourceType: 'video',
      materialId: lectureId || 'vid-1',
      title: activeVideoTitle || 'Lecture Notes',
      startTimestamp: currentVideoTime,
      startPage: null,
    };
    const firstHeading = notes
      .split('\n')
      .find((line) => line.trim().startsWith('#'))
      ?.replace(/^#+\s*/, '')
      .trim();

    const savedTitle = firstHeading || origin.title || activeVideoTitle || 'Lecture Note';
    const tsLabel = formatTime ? formatTime(currentVideoTime) : '00:00';

    const savedRecord = await saveLectureNote({
      userId: userId || DEFAULT_STUDENT_ID,
      courseId: courseId || 'general',
      lectureId: lectureId || 'general',
      title: savedTitle,
      content: notes,
      strokesJson: strokes,
      timestampLabel: tsMatches[0] || tsLabel,
    });
    scopeStateRef.current.dirty = false;
    onSavedNote?.(savedRecord);

    if (onSaveNoteToDrawer) {
      await onSaveNoteToDrawer({
        title: savedTitle,
        typedText: notes,
        strokesJson: strokes,
        originContext: origin,
        timestamps: Array.from(new Set(tsMatches)),
      });
    }
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2500);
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
    link.download = `cogniraAI_Notes_${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Outside Fullscreen Video Mode: never render floating bubble when closed
  if (!isFullscreenVideo && !isOpen) return null;
  if (!isFullscreenVideo && isBubble) return null;
  if (disableBubbleTrigger && (isBubble || !isOpen)) return null;

  const isDockedInline = Boolean(docked && !isFullscreenVideo);
  const showBubbleView = !disableBubbleTrigger && isFullscreenVideo && (isBubble || !isOpen);

  // Smooth 5%–20% Translucent-to-Transparent Interpolation & Opposite-Contrast Engine
  const alpha = opacity / 100;
  const blurPx = opacity >= 20 ? 12 : opacity <= 5 ? 0 : ((opacity - 5) / 15) * 12;
  const frameFactor = opacity >= 20 ? 1 : opacity <= 5 ? 0 : (opacity - 5) / 15;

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

  const computedTransformOrigin = originRect
    ? `${Math.round(originRect.left + originRect.width / 2 - position.x)}px ${Math.round(
        originRect.top + originRect.height / 2 - position.y
      )}px`
    : 'top right';

  const notepadNode = showBubbleView ? (
    <div
      data-testid="fullscreen-notepad-bubble"
      data-unified-notepad-trigger="true"
      onPointerDown={handleBubblePointerDown}
      style={{
        left: `${bubblePos.x}px`,
        top: `${bubblePos.y}px`,
        width: `${BUBBLE_SIZE}px`,
        height: `${BUBBLE_SIZE}px`,
      }}
      title="Drag to any corner or click to open Study Notepad"
      className={`fixed z-[70] rounded-full backdrop-blur-md shadow-lg border flex items-center justify-center cursor-grab active:cursor-grabbing select-none ${
        useDarkSurface
          ? 'bg-slate-900/75 border-slate-400/30 text-white'
          : 'bg-white/80 border-slate-300/80 text-slate-900'
      } ${isSnapping ? 'transition-all duration-300 ease-out' : ''}`}
    >
      <PenLine className="w-4 h-4" />
      <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-indigo-500" />
    </div>
  ) : (
    <div
      ref={dragRef}
      data-testid="floating-notepad-panel"
      data-notepad-mode={isDockedInline ? 'docked' : 'floating'}
      onMouseMove={recordActivity}
      style={{
        ...(isDockedInline
          ? {}
          : {
              left: `clamp(8px, ${position.x}px, max(8px, calc(100dvw - min(${panelSize.width}px, 90dvw) - 8px)))`,
              top: `clamp(8px, ${position.y}px, max(8px, calc(100dvh - min(${panelSize.height}px, 82dvh) - 8px)))`,
              width: `${panelSize.width}px`,
              height: `${panelSize.height}px`,
              transformOrigin: computedTransformOrigin,
            }),
        backgroundColor: bgColor,
        backdropFilter: `blur(${blurPx.toFixed(1)}px)`,
        WebkitBackdropFilter: `blur(${blurPx.toFixed(1)}px)`,
        borderColor,
        boxShadow,
        color: textColor,
        transition:
          'background-color 250ms ease, backdrop-filter 250ms ease, border-color 250ms ease, box-shadow 250ms ease, color 200ms ease',
      }}
      className={
        isDockedInline
          ? 'w-full rounded-2xl border flex flex-col overflow-hidden ' + (compactDocked ? 'h-64' : 'h-[460px]')
          : 'fixed z-[70] max-w-[90dvw] max-h-[82dvh] rounded-2xl border flex flex-col overflow-hidden animate-in zoom-in-95 fade-in duration-200'
      }
    >
      {/* Header / Drag Handle */}
      <div
        onMouseDown={isDockedInline ? undefined : handlePanelMouseDown}
        style={{
          backgroundColor: headerBg,
          borderColor,
          transition: 'background-color 250ms ease, border-color 250ms ease',
        }}
        className={`flex items-center justify-between px-3.5 py-2.5 border-b select-none ${
          isDockedInline ? '' : 'cursor-move'
        }`}
      >
        <div className="flex items-center space-x-2 min-w-0">
          {!isDockedInline && <GripHorizontal className={`w-4 h-4 ${mutedTextClass} shrink-0`} />}
          <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <FileText className="w-3.5 h-3.5" />
          </div>
          <span className={`text-xs font-bold tracking-tight truncate ${textShadowClass}`}>
            {activeVideoTitle ? `Notes — ${activeVideoTitle}` : 'Study Notepad'}
          </span>
        </div>

        <div className="flex items-center space-x-1 shrink-0">
          {showTimestampAction && (
          <button
            type="button"
            onClick={handlePinTimestamp}
            title={`Pin video timestamp [${formatTime(currentVideoTime)}]`}
            className="flex items-center space-x-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
          >
            <Clock className="w-3 h-3" />
            <span>+ Pin [{formatTime(currentVideoTime)}]</span>
          </button>
          )}

          {onToggleDocked && !isFullscreenVideo && (
            <button
              type="button"
              onClick={onToggleDocked}
              aria-label={isDockedInline ? 'Float Note Taker' : 'Dock Note Taker'}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-[11px] font-bold transition-colors cursor-pointer"
            >
              {isDockedInline ? (
                <>
                  <Maximize2 className="w-3 h-3 text-indigo-400" />
                  <span>Float</span>
                </>
              ) : (
                <>
                  <Minimize2 className="w-3 h-3 text-indigo-400" />
                  <span>Dock</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSettings(!showSettings)}
            title="Adjust glass opacity (5% - 95%)"
            className={`p-1 rounded-lg hover:bg-slate-500/20 transition-colors cursor-pointer ${mutedTextClass}`}
          >
            <Sliders className="w-3.5 h-3.5" />
          </button>

          {!isDockedInline && (
            <>
              <button
                type="button"
                onClick={handleMinimizeToBubble}
                className={`p-1 rounded-lg hover:bg-slate-500/20 transition-colors cursor-pointer ${mutedTextClass}`}
                title={
                  isFullscreenVideo && !disableBubbleTrigger
                    ? 'Minimize to Corner Bubble'
                    : 'Minimize to Notes Button'
                }
              >
                <Minus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onClose}
                className={`p-1 rounded-lg hover:text-red-500 hover:bg-red-500/15 transition-colors cursor-pointer ${mutedTextClass}`}
                title="Close Notepad"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Opacity Slider Panel */}
      {showSettings && (
        <div style={{ borderColor }} className="px-4 py-2.5 border-b space-y-2 text-xs">
          <div className="flex items-center justify-between">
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
          <label className="flex items-center space-x-2 text-[11px] cursor-pointer">
            <input
              type="checkbox"
              checked={autoCollapseIdle}
              onChange={(e) => setAutoCollapseIdle(e.target.checked)}
              className="rounded accent-indigo-600"
            />
            <span className={mutedTextClass}>Auto-collapse to bubble after 15s idle</span>
          </label>
        </div>
      )}

      {/* Sub-Toolbar: Mode, Stylus Pen, Swatches, Save to Drawer */}
      <div
        style={{ borderColor }}
        className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-1.5 border-b text-xs"
      >
        <div className="flex items-center space-x-1">
          <button
            type="button"
            onClick={() => {
              setStylusMode(false);
              setActiveTab('edit');
            }}
            className={`flex items-center space-x-1 px-2 py-1 rounded-md font-semibold cursor-pointer ${
              !stylusMode && activeTab === 'edit'
                ? 'bg-indigo-600 text-white'
                : `${mutedTextClass} hover:bg-slate-500/15`
            }`}
          >
            <Edit3 className="w-3 h-3" />
            <span>Type</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStylusMode(!stylusMode);
              setActiveTab('edit');
            }}
            title="Toggle Stylus / Pen Ink Overlay"
            className={`flex items-center space-x-1 px-2 py-1 rounded-md font-semibold cursor-pointer ${
              stylusMode
                ? 'bg-indigo-600 text-white'
                : `${mutedTextClass} hover:bg-slate-500/15`
            }`}
          >
            <PenTool className="w-3 h-3" />
            <span>Stylus</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStylusMode(false);
              setActiveTab('preview');
            }}
            className={`flex items-center space-x-1 px-2 py-1 rounded-md font-semibold cursor-pointer ${
              !stylusMode && activeTab === 'preview'
                ? 'bg-indigo-600 text-white'
                : `${mutedTextClass} hover:bg-slate-500/15`
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>Links</span>
          </button>
        </div>

        <div className="flex items-center space-x-1">
          {stylusMode && (
            <div className="flex items-center space-x-1 mr-1 pr-1 border-r border-slate-300/40">
              {[
                { id: 'adaptive', bg: useDarkSurface ? '#FFFFFF' : '#09090B', label: 'Adaptive' },
                { id: '#4f46e5', bg: '#4f46e5', label: 'Indigo' },
                { id: '#e11d48', bg: '#e11d48', label: 'Rose' },
              ].map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => setInkColor(sw.id)}
                  title={sw.label}
                  style={{ backgroundColor: sw.bg }}
                  className={`w-3.5 h-3.5 rounded-full border cursor-pointer ${
                    inkColor === sw.id ? 'ring-2 ring-indigo-500 ring-offset-1' : 'border-slate-400'
                  }`}
                />
              ))}
              <select
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                className="text-[10px] font-mono bg-transparent border border-slate-400/40 rounded px-1 py-0.5"
              >
                <option value={2}>2px</option>
                <option value={3.5}>4px</option>
                <option value={6}>6px</option>
              </select>
              {strokes.length > 0 && (
                <CrushDeleteButton
                  previewTitle="Ink Strokes"
                  onDelete={() => setStrokes([])}
                  title="Clear ink strokes"
                  className="p-1 text-rose-500 hover:bg-rose-500/15 rounded cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </CrushDeleteButton>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handlePolishNotes}
            disabled={isPolishing}
            className="flex items-center space-x-1 px-2 py-1 rounded-md bg-indigo-500/15 hover:bg-indigo-500/25 font-bold text-[11px] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isPolishing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
            <span>Polish</span>
          </button>

          <button
            type="button"
            onClick={handleSaveToDrawer}
            title="Save linked note to Study Drawer"
            className="flex items-center space-x-1 px-2 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 font-bold text-[11px] transition-colors cursor-pointer"
          >
            {savedToast ? <Check className="w-3 h-3 text-emerald-500" /> : <BookmarkPlus className="w-3 h-3" />}
            <span>{savedToast ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyNotes}
            title="Copy notes"
            className={`p-1 rounded hover:bg-slate-500/15 cursor-pointer ${mutedTextClass}`}
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={handleDownloadNotes}
            title="Download Markdown"
            className={`p-1 rounded hover:bg-slate-500/15 cursor-pointer ${mutedTextClass}`}
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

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

      {/* Hybrid Typed + Stylus Ink Canvas Area */}
      <div className="relative flex-1 overflow-hidden">
        <div className="absolute inset-0 p-3.5 overflow-x-hidden overflow-y-auto break-words">
          {activeTab === 'edit' ? (
            <textarea
              value={notes}
              onChange={(e) => handleNotesChange(e.target.value)}
              style={{ color: textColor }}
              placeholder="Write study notes here... Toggle Stylus to draw with pen or mouse."
              className={`w-full h-full bg-transparent text-xs sm:text-sm font-mono leading-relaxed outline-none resize-none overflow-x-hidden overflow-y-auto break-words placeholder:opacity-60 ${textShadowClass}`}
            />
          ) : (
            <div className="h-full overflow-x-hidden overflow-y-auto break-words">
              {renderPreviewWithClickableTimestamps(notes)}
            </div>
          )}
        </div>

        {/* Transparent Pointer-Events Ink Canvas Overlay */}
        <canvas
          ref={canvasRef}
          width={440}
          height={420}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          style={{
            touchAction: 'none',
            pointerEvents: stylusMode ? 'auto' : 'none',
          }}
          className={`absolute inset-0 w-full h-full ${stylusMode ? 'cursor-crosshair' : ''}`}
        />
      </div>

      {/* Interactive Resize Handles (Right, Bottom, Bottom-Right Corner) */}
      {!isDockedInline && (
        <>
          <div
            data-testid="notepad-resize-right"
            onMouseDown={startPanelResize('right')}
            aria-label="Resize notepad width"
            className="absolute top-10 right-0 bottom-3 w-1.5 cursor-ew-resize hover:bg-indigo-500/30 transition-colors"
          />
          <div
            data-testid="notepad-resize-bottom"
            onMouseDown={startPanelResize('bottom')}
            aria-label="Resize notepad height"
            className="absolute left-3 right-3 bottom-0 h-1.5 cursor-ns-resize hover:bg-indigo-500/30 transition-colors"
          />
          <div
            data-testid="notepad-resize-corner"
            onMouseDown={startPanelResize('corner')}
            title="Drag to resize notepad"
            aria-label="Resize notepad"
            className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-slate-400 hover:text-indigo-500"
          >
            <span className="w-2 h-2 border-r-2 border-b-2 border-current rounded-br-[2px]" />
          </div>
        </>
      )}
    </div>
  );

  if (fullscreenHostEl) {
    return createPortal(notepadNode, fullscreenHostEl);
  }
  return notepadNode;
}

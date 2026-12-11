import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BrainCircuit,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  Plus,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import MCQItemCard from './MCQItemCard';
import {
  addPlaylistItem,
  generateLectureMcqBank,
  getLectureById,
  updateLectureItem,
} from '../services/playlistClient';
import * as dbClient from '../services/dbClient';

const {
  getCachedMaterials,
  getQuestionBank,
  saveQuestionBank,
  saveQuiz,
  updatePublishedQuizAndMaterial,
} = dbClient;

const getPdfFromVault =
  dbClient.idbGetPdfVault || (async () => null);
import { generateKnowledgeFromChunks } from '../services/mcqGenerator';
import { chunkPdfPages } from '../services/quizEngine';
import { computeQuestionsPerQuiz, MAX_QUIZ_ATTEMPTS } from '../services/quizSampler';

const LETTERS = ['A', 'B', 'C', 'D'];
const TABS = [
  { id: 'manual', label: 'Manual Quiz Builder' },
  { id: 'bulk', label: 'Bulk Paste / CSV' },
  { id: 'ai', label: 'AI Generate' },
  { id: 'preview', label: 'Preview MCQs' },
];

function normalizeMcqRecord(q, idx = 0) {
  return {
    id: q?.id || `mcq-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    question: String(q?.question || '').trim(),
    options: Array.isArray(q?.options)
      ? [...q.options, '', '', '', ''].slice(0, 4).map((o) => String(o || '').trim())
      : ['', '', '', ''],
    correctIndex: Math.min(3, Math.max(0, Number(q?.correctIndex ?? 0))),
    conceptTag: String(q?.conceptTag || '').trim(),
    explanation: String(q?.explanation || '').trim(),
  };
}

function splitCsvLine(line = '', sep = ',') {
  if (sep === '|') {
    return String(line).split('|').map((c) => c.trim());
  }
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function escapeCsvCell(val = '') {
  const s = String(val ?? '').trim();
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function parseBulkLines(rawText = '') {
  const lines = String(rawText || '')
    .split(/\r?\n(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed = [];
  const errors = [];

  const firstLine = lines[0] || '';
  const sep = splitCsvLine(firstLine, ',').length >= 6 ? ',' : '|';
  lines.forEach((line, idx) => {
    const cols = splitCsvLine(line, sep);
    // Skip header row if detected
    if (idx === 0 && /^question\b/i.test(cols[0] || '')) return;
    if (cols.length < 6) {
      errors.push(`Line ${idx + 1}: expected at least 6 columns (Question, A, B, C, D, Correct A-D).`);
      return;
    }
    const [question, optA, optB, optC, optD, correctRaw, conceptTag = '', explanation = ''] = cols;
    const letterIdx = LETTERS.indexOf(String(correctRaw || '').trim().toUpperCase());
    const correctIndex = letterIdx >= 0 ? letterIdx : /^[0-3]$/.test(correctRaw) ? Number(correctRaw) : -1;
    if (correctIndex < 0) {
      errors.push(`Line ${idx + 1}: enter a correct answer of A through D or 0 through 3.`);
      return;
    }

    if (!question || !optA || !optB || !optC || !optD) {
      errors.push(`Line ${idx + 1}: question and all 4 options are required.`);
      return;
    }

    parsed.push(
      normalizeMcqRecord(
        {
          question,
          options: [optA, optB, optC, optD],
          correctIndex,
          conceptTag,
          explanation,
        },
        idx
      )
    );
  });

  return { parsed, errors };
}

export function downloadSampleMcqCsv() {
    const sample = [
      'Question,Option A,Option B,Option C,Option D,Correct Letter (A-D),Concept Tag',
      '"What is 2+2, in base 10?",3,4,5,6,B,Arithmetic',
      'Which HTTP status code indicates Created?,200,201,400,404,B,REST APIs',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_mcq_import.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function buildLocalSentenceMcqs(sourceText = '', topic = 'Course Concepts', maxCount = 5) {
  const cleanText = String(sourceText || '').replace(/\s+/g, ' ').trim();
  if (!cleanText) return [];

  const sentences = cleanText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25);

  const pool = sentences.length > 0 ? sentences : [cleanText];
  const fallbackTerms = [
    'Invariant Preservation',
    'Boundary Condition',
    'Asymptotic Complexity',
    'State Synchronization',
    'Deterministic Hashing',
    'Indexed Lookup',
  ];

  const extractedTerms = pool
    .map((s) => {
      const words = s
        .replace(/[^a-zA-Z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 5);
      return words.sort((a, b) => b.length - a.length)[0] || '';
    })
    .filter(Boolean);

  return pool.slice(0, maxCount).map((sentence, idx) => {
    const answerTerm =
      extractedTerms[idx] || fallbackTerms[idx % fallbackTerms.length];
    const distractors = [...extractedTerms, ...fallbackTerms]
      .filter((t) => t.toLowerCase() !== answerTerm.toLowerCase())
      .filter((t, i, arr) => arr.indexOf(t) === i)
      .slice(0, 3);
    while (distractors.length < 3) {
      distractors.push(`Concept Option ${distractors.length + 1}`);
    }

    const maskedSentence = sentence.includes(answerTerm)
      ? sentence.replace(new RegExp(`\\b${answerTerm}\\b`, 'i'), '______')
      : `Which key concept best completes this statement from ${topic}: "${sentence.slice(0, 120)}${sentence.length > 120 ? '...' : ''}"?`;

    const correctIndex = idx % 4;
    const options = [...distractors];
    options.splice(correctIndex, 0, answerTerm);

    return normalizeMcqRecord(
      {
        question: maskedSentence,
        options: options.slice(0, 4),
        correctIndex,
        conceptTag: topic || 'Study Material',
        explanation: `Derived from source material: "${sentence.slice(0, 160)}"`,
      },
      idx
    );
  });
}

export default function MCQStudioModal({
  isOpen = false,
  onClose,
  target = null, // { kind: 'lecture' | 'pdf' | 'module', id?, lecture?, materialId?, quizId?, courseId?, moduleId?, title? }
  initialTab = 'manual',
  userRole = 'teacher',
  onSaved,
}) {
  // 100% of hooks unconditionally at the very top (never after early return)
  const [activeTab, setActiveTab] = useState(initialTab || 'manual');
  const [quizTitle, setQuizTitle] = useState('');
  const [questions, setQuestions] = useState([]);
  const [createdModuleItemId, setCreatedModuleItemId] = useState('');

  // Manual Question Form state
  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState(0);
  const [conceptTag, setConceptTag] = useState('');
  const [explanation, setExplanation] = useState('');
  const [formError, setFormError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  // Bulk Paste / CSV state
  const [bulkText, setBulkText] = useState('');
  const [bulkFileNotice, setBulkFileNotice] = useState('');
  const [bankPage, setBankPage] = useState(1);
  const [saving, setSaving] = useState(false);

  const handleSpreadsheetUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    setBulkFileNotice('');
    try {
      const lower = String(file.name || '').toLowerCase();
      if (lower.endsWith('.csv')) {
        const text = await file.text();
        setBulkText(text.trim());
        setBulkFileNotice(`Loaded CSV: ${file.name}`);
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) {
          setFormError('No worksheet found in the uploaded Excel file.');
          return;
        }
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], {
          header: 1,
          defval: '',
        });
        const formatted = rows
          .filter((r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== ''))
          .filter((r, idx) => !(idx === 0 && /^question\b/i.test(String(r[0] || '').trim())))
          .map((r) => r.slice(0, 8).map(escapeCsvCell).join(', '))
          .join('\n');
        setBulkText(formatted);
        setBulkFileNotice(`Loaded Excel: ${file.name}`);
      }
    } catch {
      setFormError('Could not parse the uploaded CSV/Excel file.');
    } finally {
      e.target.value = '';
    }
  };



  // AI Generate state
  const [aiSourceText, setAiSourceText] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);

  // Interactive Preview state
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewSelectedOpt, setPreviewSelectedOpt] = useState(null);

  const loadTargetBank = useCallback(() => {
    if (!isOpen || !target) return;
    setActiveTab(initialTab || 'manual');
    setFormError('');
    setStatusNotice('');
    setPreviewIdx(0);
    setPreviewSelectedOpt(null);
    setCreatedModuleItemId('');

    if (target.kind === 'lecture') {
      const lecId = target.id || target.lecture?.id || target.lecture?._id || '';
      const liveLec = (lecId ? getLectureById(lecId) : null) || target.lecture || {};
      const bank = Array.isArray(liveLec.mcqBank) && liveLec.mcqBank.length > 0
        ? liveLec.mcqBank
        : Array.isArray(liveLec.cached_mcqs)
          ? liveLec.cached_mcqs
          : [];
      setQuizTitle(liveLec.quizTitle || liveLec.title || target.title || 'Lecture Quiz');
      setQuestions(bank.map(normalizeMcqRecord));
      setAiSourceText(
        liveLec.attached_notes ||
          liveLec.notes ||
          liveLec.lectureNotes ||
          liveLec.transcriptText ||
          liveLec.transcript ||
          liveLec.summary ||
          ''
      );
    } else if (target.kind === 'pdf') {
      const matId = target.materialId || target.id || '';
      const mats = getCachedMaterials();
      const mat = mats.find((m) => (m._id || m.id) === matId) || {};
      const bank = getQuestionBank(matId) || [];
      setQuizTitle(target.title || mat.title || 'Course PDF Quiz');
      setQuestions(bank.map(normalizeMcqRecord));
      setAiSourceText(mat.rawText || '');
    } else if (target.kind === 'module') {
      setQuizTitle(target.title || `${target.moduleTitle || 'Module'} Quiz`);
      setQuestions([]);
      setAiSourceText('');
    }
  }, [isOpen, target, initialTab]);

  useEffect(() => {
    if (!isOpen || !target) return undefined;
    loadTargetBank();

    let cancelled = false;
    const hasTargetChunks = Array.isArray(target.chunks) && target.chunks.length > 0;
    const matId =
      target.materialId ||
      (target.kind === 'pdf' ? target.id : '') ||
      target.lecture?.attached_pdf_id ||
      target.lecture?.materialId ||
      '';

    if (!hasTargetChunks && matId) {
      getPdfFromVault(matId)
        .then((vault) => {
          if (cancelled || !vault) return;
          const pagesText = Array.isArray(vault.pages)
            ? vault.pages
                .map((p) => (typeof p === 'string' ? p : p?.text || ''))
                .filter(Boolean)
                .join('\n\n')
            : '';
          const hydrated = pagesText || vault.rawText || '';
          if (hydrated.trim()) {
            setAiSourceText((prev) => (prev.trim() ? prev : hydrated));
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, target, loadTargetBank]);

  const bulkPreview = useMemo(() => {
    if (!isOpen || !target) return { parsed: [], errors: [] };
    return parseBulkLines(bulkText);
  }, [isOpen, target, bulkText]);

  const questionsPerAttempt = useMemo(
    () => computeQuestionsPerQuiz(questions.length, 4),
    [questions.length]
  );

  const persistBank = useCallback(
    async (nextBank, nextTitle = quizTitle) => {
      if (!target) return;
      setSaving(true);
      try {
        const normalized = nextBank.map(normalizeMcqRecord);
        setQuestions(normalized);

        if (target.kind === 'lecture') {
          const lecId = target.id || target.lecture?.id || target.lecture?._id;
          if (lecId) {
            await updateLectureItem({
              itemId: lecId,
              quizTitle: nextTitle,
              cached_mcqs: normalized,
              mcqBank: normalized,
              userRole,
            });
          }
        } else if (target.kind === 'pdf') {
          const matId = target.materialId || target.id;
          if (matId) {
            await saveQuestionBank(matId, normalized);
            if (target.quizId) {
              await updatePublishedQuizAndMaterial({
                quizId: target.quizId,
                materialId: matId,
                title: nextTitle,
                questions: normalized,
              });
            } else {
              await saveQuiz({
                materialId: matId,
                title: nextTitle,
                questionsCount: normalized.length,
              });
            }
          }
        } else if (target.kind === 'module') {
          if (createdModuleItemId) {
            await updateLectureItem({
              itemId: createdModuleItemId,
              title: nextTitle || 'Module Quiz',
              cached_mcqs: normalized,
              mcqBank: normalized,
              userRole,
            });
          } else if (target.courseId && target.moduleId) {
            const res = await addPlaylistItem({
              playlistId: target.courseId,
              moduleId: target.moduleId,
              title: nextTitle || 'Module Quiz',
              cached_mcqs: normalized,
              userRole,
            });
            const newId = res?.item?.id || res?.item?._id || '';
            if (newId) setCreatedModuleItemId(newId);
          }
        }

        onSaved?.(normalized);
      } finally {
        setSaving(false);
      }
    },
    [target, quizTitle, userRole, createdModuleItemId, onSaved]
  );

  // Safe early return strictly AFTER 100% of hooks
  if (!isOpen || !target) return null;

  const handleAddManualQuestion = async (e) => {
    e?.preventDefault();
    const cleanPrompt = prompt.trim();
    const cleanOpts = options.map((o) => String(o || '').trim());
    if (!cleanPrompt) {
      setFormError('Question prompt is required.');
      return;
    }
    if (cleanOpts.some((o) => !o)) {
      setFormError('All 4 options (A, B, C, D) are required.');
      return;
    }

    const newMcq = normalizeMcqRecord({
      question: cleanPrompt,
      options: cleanOpts,
      correctIndex,
      conceptTag,
      explanation,
    });

    const nextBank = [...questions, newMcq];
    await persistBank(nextBank, quizTitle);

    setPrompt('');
    setOptions(['', '', '', '']);
    setCorrectIndex(0);
    setConceptTag('');
    setExplanation('');
    setFormError('');
    setStatusNotice(`Added question (${nextBank.length} total MCQs saved).`);
  };

  const handleImportBulk = async () => {
    if (bulkPreview.parsed.length === 0) return;
    const nextBank = [...questions, ...bulkPreview.parsed];
    await persistBank(nextBank, quizTitle);
    setBulkText('');
    setStatusNotice(`Imported ${bulkPreview.parsed.length} questions (${nextBank.length} total).`);
    setActiveTab('manual');
  };

  const handleAiGenerate = async () => {
    setAiGenerating(true);
    setFormError('');
    try {
      let generated = [];
      let usedFallback = false;

      // 1. Hydrate chunks/pages via getPdfFromVault() when target.chunks is empty
      let resolvedChunks = Array.isArray(target.chunks) && target.chunks.length > 0
        ? target.chunks
        : [];
      let fallbackSourceText =
        aiSourceText ||
        target.lecture?.attached_notes ||
        target.lecture?.notes ||
        target.lecture?.lectureNotes ||
        target.lecture?.transcriptText ||
        target.lecture?.transcript ||
        target.lecture?.summary ||
        '';

      const matId =
        target.materialId ||
        (target.kind === 'pdf' ? target.id : '') ||
        target.lecture?.attached_pdf_id ||
        target.lecture?.materialId ||
        '';

      if (resolvedChunks.length === 0 && matId) {
        try {
          const vault = await getPdfFromVault(matId);
          if (vault) {
            if (Array.isArray(vault.chunks) && vault.chunks.length > 0) {
              resolvedChunks = vault.chunks;
            } else if (Array.isArray(vault.pages) && vault.pages.length > 0) {
              const normalizedPages = vault.pages.map((p, idx) =>
                typeof p === 'string'
                  ? { pageNumber: idx + 1, text: p }
                  : { pageNumber: p?.pageNumber || idx + 1, text: p?.text || '' }
              );
              resolvedChunks = chunkPdfPages(normalizedPages, 800);
              const pageText = normalizedPages.map((p) => p.text).filter(Boolean).join('\n\n');
              if (pageText.trim()) fallbackSourceText = pageText;
            } else if (vault.rawText) {
              fallbackSourceText = vault.rawText;
            }
          }
        } catch {
          // ignore vault read error and continue with lesson notes/transcript fallback
        }
      }

      if (resolvedChunks.length === 0) {
        resolvedChunks = chunkPdfPages(
          [{ pageNumber: 1, text: fallbackSourceText || quizTitle || 'Course study guide concepts.' }],
          800
        );
      }

      const effectiveText =
        fallbackSourceText ||
        resolvedChunks.map((c) => c?.text || c?.content || '').filter(Boolean).join(' ') ||
        quizTitle;

      try {
        if (target.kind === 'lecture') {
          const lecId = target.id || target.lecture?.id || target.lecture?._id;
          if (lecId) {
            const res = await generateLectureMcqBank({
              itemId: lecId,
              notesText: effectiveText,
              userRole,
            });
            generated = res?.mcqs || [];
          }
        } else {
          const res = await generateKnowledgeFromChunks(resolvedChunks, { topic: quizTitle });
          generated = res?.mcqs || [];
        }
      } catch {
        generated = [];
      }

      // 2. Local sentence-based MCQ fallback if Gemini/Ollama API fails or returns empty
      if (!Array.isArray(generated) || generated.length === 0) {
        generated = buildLocalSentenceMcqs(effectiveText, quizTitle, 5);
        usedFallback = generated.length > 0;
      }

      if (generated.length > 0) {
        const existingPrompts = new Set(questions.map((q) => q.question.toLowerCase()));
        const uniqueNew = generated
          .map(normalizeMcqRecord)
          .filter((g) => g.question && !existingPrompts.has(g.question.toLowerCase()));
        const nextBank = [...questions, ...uniqueNew];
        await persistBank(nextBank, quizTitle);
        setStatusNotice(
          usedFallback
            ? `Generated ${uniqueNew.length} local sentence-based fallback MCQs (${nextBank.length} total).`
            : `Generated ${uniqueNew.length} unique AI MCQs (${nextBank.length} total).`
        );
      } else {
        setFormError('No source text available to generate MCQs. Add notes, transcript, or attach a PDF first.');
      }
    } finally {
      setAiGenerating(false);
    }
  };

  const safePreviewIdx = Math.min(previewIdx, Math.max(0, questions.length - 1));
  const currentPreviewMcq = questions[safePreviewIdx] || null;

  return (
    <div
      data-testid="mcq-studio-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-4xl w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <BrainCircuit className="w-3.5 h-3.5" />
                MCQ Studio &amp; Quiz Builder
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                &gt;60% Pass • Dynamic Quiz Sizing
              </span>
            </div>
            <input
              type="text"
              value={quizTitle}
              onChange={(e) => setQuizTitle(e.target.value)}
              onBlur={() => {
                if (questions.length > 0) persistBank(questions, quizTitle);
              }}
              aria-label="Quiz Title"
              placeholder="Quiz Title..."
              className="mt-1 w-full max-w-md px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-extrabold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              data-testid="mcq-studio-total-count"
              className="px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-xs font-bold"
            >
              {questions.length} {questions.length === 1 ? 'MCQ' : 'MCQs'}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close MCQ Studio"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 4 Clean Tabs */}
        <div className="px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center gap-2">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {statusNotice && (
            <div
              role="status"
              className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between"
            >
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice('')}
                className="text-emerald-700 dark:text-emerald-300 hover:opacity-75 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* TAB 1: Manual Quiz Builder */}
          {activeTab === 'manual' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddManualQuestion}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
              >
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  Add Question
                </h3>

                <div>
                  <label
                    htmlFor="manual-mcq-prompt"
                    className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Question Prompt *
                  </label>
                  <textarea
                    id="manual-mcq-prompt"
                    rows={2}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Enter the question stem..."
                    className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {LETTERS.map((letter, idx) => {
                    const isSelected = correctIndex === idx;
                    return (
                      <div
                        key={letter}
                        className={`p-2.5 rounded-xl border transition-colors ${
                          isSelected
                            ? 'bg-emerald-500/15 border-emerald-500/50'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor={`manual-opt-${letter}`}
                            className="font-bold text-slate-700 dark:text-slate-200"
                          >
                            Option {letter}
                          </label>
                          <label className="inline-flex items-center gap-1 cursor-pointer text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            <input
                              type="radio"
                              name="manual-correct-answer"
                              checked={isSelected}
                              onChange={() => setCorrectIndex(idx)}
                              aria-label={`Correct Answer Option ${letter}`}
                              className="accent-emerald-600 cursor-pointer"
                            />
                            <span>Correct Answer</span>
                          </label>
                        </div>
                        <input
                          id={`manual-opt-${letter}`}
                          type="text"
                          value={options[idx]}
                          onChange={(e) => {
                            const next = [...options];
                            next[idx] = e.target.value;
                            setOptions(next);
                          }}
                          placeholder={`Enter Option ${letter}...`}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="manual-concept-tag"
                      className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Concept / Topic Tag (optional)
                    </label>
                    <input
                      id="manual-concept-tag"
                      type="text"
                      value={conceptTag}
                      onChange={(e) => setConceptTag(e.target.value)}
                      placeholder="e.g., Binary Trees"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manual-explanation"
                      className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Explanation (optional)
                    </label>
                    <input
                      id="manual-explanation"
                      type="text"
                      value={explanation}
                      onChange={(e) => setExplanation(e.target.value)}
                      placeholder="Why the correct option is right..."
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                {formError && (
                  <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {formError}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Question</span>
                  </button>
                </div>
              </form>

              {/* Saved Question Bank List (10 per page + sticky Save Quiz) */}
              {(() => {
                const perPage = 10;
                const totalBankPages = Math.max(1, Math.ceil(questions.length / perPage));
                const safeBankPage = Math.min(Math.max(1, bankPage), totalBankPages);
                const bankStart = (safeBankPage - 1) * perPage;
                const pagedBank = questions.slice(bankStart, bankStart + perPage);

                const renderBankBar = (pos) => (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-950/95 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-slate-800 dark:text-slate-200">
                        Saved Question Bank ({questions.length})
                      </span>
                      {totalBankPages > 1 && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safeBankPage <= 1}
                            onClick={() => setBankPage((p) => Math.max(1, p - 1))}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 font-semibold cursor-pointer"
                          >
                            Previous
                          </button>
                          <span className="font-mono text-[11px]">
                            Page {safeBankPage} of {totalBankPages}
                          </span>
                          <button
                            type="button"
                            disabled={safeBankPage >= totalBankPages}
                            onClick={() => setBankPage((p) => Math.min(totalBankPages, p + 1))}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 font-semibold cursor-pointer"
                          >
                            Next
                          </button>
                          <select
                            aria-label={`Jump to bank page (${pos})`}
                            value={safeBankPage}
                            onChange={(e) => setBankPage(Number(e.target.value))}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px]"
                          >
                            {Array.from({ length: totalBankPages }, (_, i) => (
                              <option key={i + 1} value={i + 1}>
                                Page {i + 1}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={saving || questions.length === 0}
                      onClick={() => persistBank(questions, quizTitle)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold cursor-pointer"
                    >
                      {saving ? 'Saving...' : 'Save Quiz'}
                    </button>
                  </div>
                );

                return (
                  <div className="space-y-2.5">
                    <div className="sticky top-0 z-10 backdrop-blur-xs">
                      {renderBankBar('top')}
                    </div>
                    {questions.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        No questions saved yet. Add a question above or import via Bulk Paste / AI Generate.
                      </p>
                    ) : (
                      <>
                        <div className="space-y-2.5">
                          {pagedBank.map((mcq, idx) => (
                            <MCQItemCard
                              key={mcq.id}
                              mcq={mcq}
                              index={bankStart + idx}
                              onUpdate={(id, patch) => {
                                const next = questions.map((q) => (q.id === id ? { ...q, ...patch } : q));
                                persistBank(next, quizTitle);
                              }}
                              onDuplicate={(item) => {
                                const copy = normalizeMcqRecord({ ...item, id: undefined });
                                persistBank([...questions, copy], quizTitle);
                              }}
                              onDelete={(id) => {
                                const next = questions.filter((q) => q.id !== id);
                                persistBank(next, quizTitle);
                              }}
                            />
                          ))}
                        </div>
                        {renderBankBar('bottom')}
                      </>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* TAB 2: Bulk Paste / CSV */}
          {activeTab === 'bulk' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                  <FileSpreadsheet className="w-4 h-4 text-indigo-500" />
                  <span>Paste CSV or Pipe-Separated Questions</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <UploadCloud className="w-4 h-4 text-indigo-500 shrink-0" />
                    <span>Upload CSV / Excel (.csv, .xlsx, .xls)</span>
                    <input
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      aria-label="Upload CSV or Excel MCQ file"
                      onChange={handleSpreadsheetUpload}
                      className="sr-only"
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    {bulkFileNotice && (
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {bulkFileNotice}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={downloadSampleMcqCsv}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Sample CSV</span>
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Format: <code>Question, Option A, Option B, Option C, Option D, Correct Letter (A-D), Concept Tag</code>
                </p>
                <textarea
                  rows={6}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder="What is 2+2?, 3, 4, 5, 6, B, Arithmetic"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
                {bulkPreview.errors.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 space-y-0.5">
                    {bulkPreview.errors.map((err, i) => (
                      <p key={i}>{err}</p>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between pt-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Valid parsed questions: {bulkPreview.parsed.length}
                  </span>
                  <button
                    type="button"
                    disabled={bulkPreview.parsed.length === 0}
                    onClick={handleImportBulk}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                  >
                    Import {bulkPreview.parsed.length} Questions
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: AI Generate */}
          {activeTab === 'ai' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                  <Sparkles className="w-4 h-4 text-indigo-500" />
                  <span>Chunked AI MCQ Generation</span>
                </div>
                <textarea
                  rows={5}
                  value={aiSourceText}
                  onChange={(e) => setAiSourceText(e.target.value)}
                  placeholder="Paste lecture notes, transcript, or key concepts to generate grounded MCQs..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={aiGenerating}
                    onClick={handleAiGenerate}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                  >
                    {aiGenerating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{aiGenerating ? 'Generating...' : 'Generate AI MCQs'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Preview MCQs (Interactive Student-Card Preview) */}
          {activeTab === 'preview' && (
            <div data-testid="mcq-studio-preview" className="space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-indigo-700 dark:text-indigo-300">
                  <Eye className="w-4 h-4" />
                  <span>
                    Students will get {questionsPerAttempt} {questionsPerAttempt === 1 ? 'question' : 'questions'} per attempt across up to {MAX_QUIZ_ATTEMPTS} attempts
                  </span>
                </div>
                {questions.length > 0 && (
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                    Question {safePreviewIdx + 1} of {questions.length}
                  </span>
                )}
              </div>

              {!currentPreviewMcq ? (
                <div className="p-8 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center text-slate-500 dark:text-slate-400">
                  No MCQs to preview yet. Add questions in Manual Quiz Builder or AI Generate first.
                </div>
              ) : (
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
                  <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {safePreviewIdx + 1}. {currentPreviewMcq.question}
                  </p>

                  <div className="space-y-2">
                    {currentPreviewMcq.options.map((opt, idx) => {
                      const isCorrect = idx === currentPreviewMcq.correctIndex;
                      const isChosen = previewSelectedOpt === idx;
                      const reveal = previewSelectedOpt !== null;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPreviewSelectedOpt(idx)}
                          className={`w-full text-left px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            reveal && isCorrect
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold'
                              : reveal && isChosen && !isCorrect
                                ? 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300 font-semibold'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-indigo-400'
                          }`}
                        >
                          <span>
                            <span className="font-mono font-bold mr-2">{LETTERS[idx]}.</span>
                            {opt}
                          </span>
                          {reveal && isCorrect && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {previewSelectedOpt !== null && (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-800 dark:text-emerald-200">
                      <p className="font-bold">
                        Correct Answer: Option {LETTERS[currentPreviewMcq.correctIndex]}
                      </p>
                      {currentPreviewMcq.explanation && (
                        <p className="mt-1 text-[11px]">{currentPreviewMcq.explanation}</p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={safePreviewIdx === 0}
                      onClick={() => {
                        setPreviewIdx((i) => Math.max(0, i - 1));
                        setPreviewSelectedOpt(null);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePreviewIdx >= questions.length - 1}
                      onClick={() => {
                        setPreviewIdx((i) => Math.min(questions.length - 1, i + 1));
                        setPreviewSelectedOpt(null);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold cursor-pointer"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useRef, useState } from 'react';
import { downloadSampleMcqCsv, parseBulkLines } from './MCQStudioModal';
import { createMainModule, addPlaylistItem, normalizeCourseModules, updateLectureItem } from '../services/playlistClient';
import { extractDocumentLossless, stripRawXmlMarkup } from '../services/documentExtractor';
import { savePdfBinaryToVault, uploadPdfBinaryToCloud } from '../services/dbClient';
import { resolveVideoLink } from '../utils/videoLinkResolver';

const modes = {
  video: 'Video Lecture',
  document: 'Notes / Document',
  quiz: 'Standalone Quiz',
  combined: 'Custom Combination',
};
const CUSTOM_COMPONENT_DEFS = [
  { key: 'video', label: 'Video' },
  { key: 'notes', label: 'Notes / Document' },
  { key: 'quiz', label: 'MCQs / Quiz' },
];
function readCustomComponents(item) {
  if (Array.isArray(item?.components) && item.components.length > 0) {
    return {
      video: item.components.includes('video'),
      notes: item.components.includes('notes') || item.components.includes('document'),
      quiz: item.components.includes('quiz'),
    };
  }
  if (item?.includeVideo !== undefined || item?.includeNotes !== undefined || item?.includeQuiz !== undefined) {
    return {
      video: Boolean(item.includeVideo),
      notes: Boolean(item.includeNotes),
      quiz: Boolean(item.includeQuiz),
    };
  }
  return { video: true, notes: true, quiz: true };
}
const steps = ['1. Choose Location', '2. Choose Content Type & Add Files/MCQs', '3. Review & Publish'];
const entityId = (item) => item?.id || item?._id || '';
const newQuestion = () => ({ id: crypto.randomUUID(), question: '', options: ['', '', '', ''], correctIndex: 0 });
function readQuestions(item) {
  const pool = item?.cached_mcqs?.length ? item.cached_mcqs : item?.mcqBank;
  return Array.isArray(pool) ? pool.map((question) => ({
    ...question, id: question.id || crypto.randomUUID(), question: question.question || question.prompt || '',
    correctIndex: Number(question.correctIndex ?? question.correct_index ?? 0),
  })) : [];
}

const field = 'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-2.5';
const button = 'rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 font-semibold disabled:opacity-50';

function readDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function prepareDocument(file, notes, title, scope) {
  const id = 'doc-' + crypto.randomUUID();
  if (!file) return { id, type: 'notes', title, text: notes, pages: [{ pageNumber: 1, text: notes }] };

  const type = file.name.toLowerCase().split('.').pop().replace('pptx', 'ppt');
  const extracted = await extractDocumentLossless(file);
  const { text = '', pages = [], slides = [], pageCount, arrayBuffer } = extracted || {};
  let dataUrl = '';
  if (file.size <= 4 * 1024 * 1024) {
    dataUrl = await readDataUrl(file);
  }
  const downloadOnly = extracted?.extractionStatus === 'metadata_only';
  if (!dataUrl && (downloadOnly || (!text.trim() && !slides.some((slide) => slide.body?.trim())))) {
    throw new Error('This file could not be read for students. Upload a smaller file or a text-readable export.');
  }
  let pdfUrl;
  if (type === 'pdf' && arrayBuffer) {
    pdfUrl = (await uploadPdfBinaryToCloud(id, arrayBuffer, { fileName: file.name }))?.pdfUrl;
    await savePdfBinaryToVault(id, arrayBuffer, { ...scope, title: file.name, totalPages: pageCount || 1, pages, chunks: extracted.chunks, pdfUrl }).catch(() => {});
  }
  if (downloadOnly) {
    const message = 'Download the original file to read this presentation.';
    return {
      id, type, title: file.name, fileName: file.name, dataUrl, downloadOnly,
      pages: [{ pageNumber: 1, text: message }],
      slides: [{ slideNumber: 1, title: file.name, body: message }],
    };
  }
  return { id, type, title: file.name, fileName: file.name, ...scope, pdfUrl, text, pages, chunks: extracted.chunks, slides, pageCount: pageCount || pages.length || slides.length || 1, dataUrl };
}

export default function PublishLessonDrawer({ store, target, userRole, onClose, onSaved, onReference }) {
  const courses = store.playlists || [];
  const [courseId, setCourseId] = useState(target.courseId || entityId(courses[0]));
  const [moduleId, setModuleId] = useState(() => target.moduleId || target.lesson?.moduleId ||
    (target.lesson && normalizeCourseModules(target.courseId, store).find((module) =>
      module.lectures?.some((entry) => entityId(entry) === entityId(target.lesson)))?.id) || '');
  const createdModule = useRef(null);
  const [moduleTitle, setModuleTitle] = useState('');
  const [lessonId, setLessonId] = useState(entityId(target.lesson));
  const [title, setTitle] = useState(target.lesson?.title || '');
  const [mode, setMode] = useState(target.type || 'video');
  const [video, setVideo] = useState('');
  const [videoFile, setVideoFile] = useState(null);
  const [duration, setDuration] = useState('10:00');
  const [freePreview, setFreePreview] = useState(false);
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState(null);
  const [questions, setQuestions] = useState(() => readQuestions(target.lesson));
  const [csv, setCsv] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [customComponents, setCustomComponents] = useState(() => readCustomComponents(target.lesson));
  const [customDropdownOpen, setCustomDropdownOpen] = useState(false);
  const [questionPage, setQuestionPage] = useState(1);
  const initialQuestionCount = useRef(readQuestions(target.lesson).length);
  const course = courses.find((entry) => entityId(entry) === courseId);
  const modules = course ? normalizeCourseModules(courseId, store).filter((module) => !module.synthetic || module.lectures.length) : [];
  const selectedModule = modules.find((entry) => entry.id === moduleId);
  const lesson = selectedModule?.lectures.find((entry) => entityId(entry) === lessonId);
  const existingDoc = lesson?.primary_document || lesson?.primaryDocument;
  const hasVideo = mode === 'video' || (mode === 'combined' && customComponents.video);
  const hasDoc = mode === 'document' || (mode === 'combined' && customComponents.notes);
  const hasQuiz = mode === 'quiz' || (mode === 'combined' && customComponents.quiz);
  const activeCustomList = CUSTOM_COMPONENT_DEFS.filter((c) => customComponents[c.key]).map((c) => c.label);
  const customSummary = activeCustomList.length > 0 ? activeCustomList.join(' + ') : 'Select components...';
  const preview = [course?.title || course?.name || 'Course', selectedModule?.title || moduleTitle.trim() || 'Module', title.trim() || 'Sub-Lecture'].join(' > ');

  function selectLesson(id, items = selectedModule?.lectures) {
    const item = items?.find((entry) => entityId(entry) === id);
    setLessonId(id);
    setTitle(item?.title || '');
    setVideo(item?.embedUrl || item?.video_url || '');
    setDuration(item?.duration || '10:00');
    setFreePreview(Boolean(item?.isFreePreview));
    setNotes(stripRawXmlMarkup(item?.attached_notes || ''));
    setFile(null);
    setVideoFile(null);
    setQuestions(readQuestions(item));
    setCsv('');
    setImportNotice('');
    setQuestionPage(1);
    setCustomComponents(readCustomComponents(item));
    setMode(modes[item?.content_type] ? item.content_type : item?.kind === 'quiz' ? 'quiz' : target.type || 'video');
  }

  function updateQuestion(id, patch) {
    setQuestions((current) => current.map((question) => question.id === id ? { ...question, ...patch } : question));
  }

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setError('');
    const link = hasVideo && !videoFile ? resolveVideoLink(video.trim()) : null;
    if (!course || (!selectedModule && !moduleTitle.trim()) || !title.trim()) {
      setError('Choose a course and enter a title for each new module or sub-lecture.');
      return;
    }
    if (step === 0) { setStep(1); return; }
    if (mode === 'combined' && !hasVideo && !hasDoc && !hasQuiz) {
      setError('Select at least one component in Custom Combination.');
      return;
    }
    if (hasVideo && !videoFile && !link?.valid) {
      setError('Enter a valid video link.');
      return;
    }
    if (hasVideo && videoFile && (!/[.](mp4|mov|webm)$/i.test(videoFile.name) || videoFile.size > 512 * 1024)) {
      setError('Upload an MP4, MOV, or WebM up to 512 KB, or use a hosted video link.');
      return;
    }
    if (hasDoc && !file && !notes.trim() && !existingDoc) {
      setError('Upload a document or enter lecture notes.');
      return;
    }
    if (hasQuiz && (!questions.length || questions.some((q) => !q.question.trim() ||
      q.options.length < 2 || q.options.some((option) => !option.trim()) || !q.options[q.correctIndex]))) {
      setError('Add at least one question and fill in every answer option.');
      return;
    }
    if (step === 1) { setStep(2); return; }

    setSaving(true);
    try {
      const resolved = hasVideo && videoFile ? resolveVideoLink(await readDataUrl(videoFile)) : link;
      const doc = hasDoc
        ? file || (!existingDoc && notes.trim()) || (existingDoc?.type === 'notes' && notes.trim())
          ? await prepareDocument(file, notes.trim(), title.trim(), { courseId, moduleId: selectedModule?.id, lectureId: lessonId })
          : existingDoc
        : null;
      let destination = selectedModule || (createdModule.current?.courseId === courseId &&
        createdModule.current?.title === moduleTitle.trim() ? createdModule.current.module : null);
      if (!destination) {
        const result = await createMainModule({ playlistId: courseId, title: moduleTitle.trim(), userRole });
        if (!result.module) throw new Error(result.error || 'Could not create the module.');
        destination = result.module;
        createdModule.current = { courseId, title: moduleTitle.trim(), module: destination };
      }
      const selectedComponents = [
        hasVideo ? 'video' : null,
        hasDoc ? 'notes' : null,
        hasQuiz ? 'quiz' : null,
      ].filter(Boolean);
      const resolvedContentType =
        mode !== 'combined'
          ? mode
          : selectedComponents.length === 1
          ? selectedComponents[0] === 'notes'
            ? 'document'
            : selectedComponents[0]
          : 'combined';
      const data = {
        moduleId: destination.id, title: title.trim(), userRole,
        content_type: resolvedContentType, kind: resolvedContentType === 'quiz' ? 'quiz' : null,
        includeVideo: hasVideo,
        includeNotes: hasDoc,
        includeQuiz: hasQuiz,
        components: selectedComponents,
        videoUrl: resolved?.embedUrl || '', embedUrl: resolved?.embedUrl || '',
        providerType: resolved?.providerLabel || resolved?.provider || '',
        thumbnailUrl: resolved?.thumbnailUrl || '',
        duration: hasVideo ? duration : '0:00',
        isFreePreview: hasVideo && freePreview,
        primary_document: doc, attachedNotes: hasDoc ? stripRawXmlMarkup(notes).trim() : '',
        ...(hasDoc && doc && (doc.chunks?.length || doc.pages?.length)
          ? {
              attachedChunks: doc.chunks?.length
                ? doc.chunks
                : doc.pages.map((p, idx) => ({
                    id: `chunk_${doc.id}_${idx + 1}`,
                    document_id: doc.id,
                    page_number: p.pageNumber || idx + 1,
                    text: p.text || '',
                    heading: p.headings?.[0] || `Page ${p.pageNumber || idx + 1}`,
                  })),
            }
          : {}),
        cached_mcqs: hasQuiz ? questions.map((q) => ({
          ...q, question: q.question.trim(), options: q.options.map((option) => option.trim()), correct_index: q.correctIndex,
        })) : [],
      };
      const result = lesson
        ? await updateLectureItem({
            ...data, itemId: lessonId, mcqBank: data.cached_mcqs, quizTitle: hasQuiz ? title.trim() : '',
            attachedPdfId: doc?.id || '', attachedPdfTitle: doc?.title || '',
            ...(doc !== existingDoc ? { attachedChunks: data.attachedChunks || [], assets: [] } : {}),
          })
        : await addPlaylistItem({ ...data, playlistId: courseId, selectedChunks: data.attachedChunks || [] });
      if (!result.item) throw new Error(result.error || 'Could not publish the lesson.');
      onSaved(result.item, result.syncStatus);
    } catch (err) {
      setError(err.message || 'Could not publish the lesson.');
    } finally {
      setSaving(false);
    }
  }

  const hasUnsavedWork = Boolean(
    saving ||
    videoFile ||
    file ||
    notes.trim() ||
    csv.trim() ||
    moduleTitle.trim() ||
    (target.lesson ? title !== (target.lesson.title || '') : title.trim()) ||
    (target.lesson ? video !== (target.lesson.video_url || target.lesson.embedUrl || '') : video.trim()) ||
    questions.length !== initialQuestionCount.current
  );

  function attemptClose() {
    if (hasUnsavedWork) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) attemptClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') attemptClose();
      }}
    >
      <form className="max-h-[calc(100dvh-2rem)] w-full max-w-2xl space-y-5 overflow-y-auto rounded-3xl bg-white p-6 text-slate-900 shadow-xl dark:bg-slate-900 dark:text-slate-100" role="dialog" aria-modal="true" aria-labelledby="publish-lesson-title" onSubmit={submit}>
        <header className="flex items-center justify-between gap-3">
          <h2 id="publish-lesson-title" className="text-xl font-bold">{target.lesson ? 'Edit Standalone Quiz' : target.type === 'quiz' ? 'Create Standalone Quiz' : target.type === 'document' ? 'Upload PDF or Lecture Notes' : 'Add Lesson'}</h2>
          <button type="button" className={button} onClick={attemptClose}>Close</button>
        </header>
        <h3 className="font-bold">{steps[step]}</h3>
        {step === 0 && <div className="space-y-3">
          <label className="block">Course
            <select autoFocus className={field} value={courseId} onChange={(event) => {
              setCourseId(event.target.value); setModuleId(''); setModuleTitle(''); selectLesson('');
            }}>
              <option value="">Select a course</option>
              {courses.map((entry) => <option key={entityId(entry)} value={entityId(entry)}>{entry.title || entry.name}</option>)}
            </select>
          </label>
          <label className="block">Module
            <select className={field} value={moduleId} disabled={!course} onChange={(event) => {
              setModuleId(event.target.value); selectLesson('');
            }}>
              <option value="">+ New Module</option>
              {modules.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
            </select>
          </label>
          {!selectedModule && <label className="block">New module title
            <input className={field} value={moduleTitle} onChange={(event) => setModuleTitle(event.target.value)} />
          </label>}
          <label className="block">Sub-Lecture
            <select className={field} value={lessonId} onChange={(event) => selectLesson(event.target.value)}>
              <option value="">+ New Sub-Lecture</option>
              {(selectedModule?.lectures || []).map((item) => <option key={entityId(item)} value={entityId(item)}>{item.title}</option>)}
            </select>
          </label>
          <label className="block">Sub-lecture title
            <input className={field} value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          {onReference && <button type="button" className="text-sm font-semibold text-indigo-500 underline" onClick={() => onReference(courseId)}>Upload a course-wide reference</button>}
        </div>}
        {step === 1 && <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="sr-only">Content type</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(modes).map(([value, label]) => (
                <label
                  key={value}
                  className={button + ' flex items-center justify-between gap-2 cursor-pointer' + (value === mode ? ' border-indigo-500 bg-indigo-500/10' : '')}
                >
                  <span className="flex items-center">
                    <input
                      type="radio"
                      className="mr-2"
                      name="publish-mode"
                      value={value}
                      checked={value === mode}
                      onChange={() => {
                        setMode(value);
                        if (value === 'combined') setCustomDropdownOpen(true);
                        else setCustomDropdownOpen(false);
                      }}
                    />
                    {label}
                  </span>
                  {value === 'combined' && (
                    <button
                      type="button"
                      data-testid="custom-combination-toggle"
                      aria-expanded={customDropdownOpen}
                      onClick={(e) => {
                        e.preventDefault();
                        setMode('combined');
                        setCustomDropdownOpen((v) => !v);
                      }}
                      className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300 underline cursor-pointer"
                    >
                      {customDropdownOpen ? 'Hide' : 'Configure'}
                    </button>
                  )}
                </label>
              ))}
            </div>

            {mode === 'combined' && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    Active Combination:{' '}
                    <span className={activeCustomList.length ? 'text-indigo-600 dark:text-indigo-300' : 'text-rose-600 dark:text-rose-400'}>
                      {customSummary}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCustomDropdownOpen((v) => !v)}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 underline cursor-pointer"
                  >
                    {customDropdownOpen ? 'Done' : 'Edit Components'}
                  </button>
                </div>

                {customDropdownOpen && (
                  <div
                    role="group"
                    aria-label="Custom combination components"
                    data-testid="custom-combination-dropdown"
                    className="grid gap-2 sm:grid-cols-3 pt-1"
                  >
                    {CUSTOM_COMPONENT_DEFS.map((comp) => (
                      <label
                        key={comp.key}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(customComponents[comp.key])}
                          onChange={(e) =>
                            setCustomComponents((prev) => ({
                              ...prev,
                              [comp.key]: e.target.checked,
                            }))
                          }
                          className="accent-indigo-600"
                        />
                        <span>{comp.label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </fieldset>
          {hasVideo && <>
            <label className="block">Video link
              <input className={field} value={video.startsWith('data:') ? '' : video} onChange={(event) => { setVideo(event.target.value); setVideoFile(null); }} placeholder="Google Drive, YouTube, or direct video URL" />
            </label>
            <label className="block">Or upload a video (up to 512 KB)
              <input className={field} type="file" accept=".mp4,.mov,.webm" onChange={(event) => setVideoFile(event.target.files[0] || null)} />
            </label>
            {(videoFile || video.startsWith('data:')) && <p className="text-sm">{videoFile?.name || 'Previously uploaded video'}</p>}
            <label className="block">Duration (mm:ss)
              <input className={field} value={duration} onChange={(event) => setDuration(event.target.value)} />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={freePreview} onChange={(event) => setFreePreview(event.target.checked)} />
              Make this video a free preview
            </label>
          </>}
          {hasDoc && <>
            <label className="block">Document (PDF, PPT, PPTX, DOCX)
              <input className={field} type="file" accept=".pdf,.ppt,.pptx,.docx" onChange={(event) => setFile(event.target.files[0] || null)} />
            </label>
            {(file || existingDoc) && <p className="text-sm">{file?.name || existingDoc.title}</p>}
            <label className="block">Lecture notes
              <textarea className={field} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
          </>}
          {hasQuiz && (() => {
            const perPage = 10;
            const totalPages = Math.max(1, Math.ceil(questions.length / perPage));
            const safePage = Math.min(Math.max(1, questionPage), totalPages);
            const startIdx = (safePage - 1) * perPage;
            const pagedQuestions = questions.slice(startIdx, startIdx + perPage);
            const isDirtyQuestions = questions.length !== initialQuestionCount.current || Boolean(importNotice);

            const renderPagerAndSave = (pos) => (
              <div
                data-testid={`quiz-pagination-bar-${pos}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/90 px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {questions.length} Question{questions.length === 1 ? '' : 's'}
                  </span>
                  {isDirtyQuestions && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      Unsaved changes
                    </span>
                  )}
                  {totalPages > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setQuestionPage((p) => Math.max(1, p - 1))}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 font-semibold cursor-pointer"
                      >
                        Previous
                      </button>
                      <span className="font-mono text-[11px]">
                        Page {safePage} of {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setQuestionPage((p) => Math.min(totalPages, p + 1))}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 font-semibold cursor-pointer"
                      >
                        Next
                      </button>
                      <select
                        aria-label={`Jump to question page (${pos})`}
                        value={safePage}
                        onChange={(e) => setQuestionPage(Number(e.target.value))}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px]"
                      >
                        {Array.from({ length: totalPages }, (_, idx) => (
                          <option key={idx + 1} value={idx + 1}>
                            Page {idx + 1}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={saving || questions.length === 0}
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  {saving ? 'Saving…' : 'Save Questions'}
                </button>
              </div>
            );

            return (
              <fieldset className="space-y-3">
                <legend className="font-semibold">Quiz questions</legend>
                <div className="sticky top-0 z-10 backdrop-blur-xs">
                  {renderPagerAndSave('top')}
                </div>
                <details className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <summary className="cursor-pointer font-semibold">Bulk import questions</summary>
                  <button type="button" className={button} onClick={downloadSampleMcqCsv}>Download sample CSV</button>
                  <label className="block">Upload CSV
                    <input type="file" accept=".csv,text/csv" className={field} onChange={async (event) => {
                      const input = event.currentTarget;
                      const file = input.files[0];
                      if (!file) return;
                      try { setCsv(await file.text()); setImportNotice(''); }
                      catch { setImportNotice('Could not read the CSV file.'); }
                      input.value = '';
                    }} />
                  </label>
                  <label className="block">Paste CSV
                    <textarea className={field} value={csv} onChange={(event) => setCsv(event.target.value)} />
                  </label>
                  <button type="button" className={button} disabled={!csv.trim()} onClick={() => {
                    const { parsed, errors } = parseBulkLines(csv);
                    if (errors.length || !parsed.length) {
                      setImportNotice(errors.join(' ') || 'No questions found.');
                      return;
                    }
                    setQuestions((current) => [...current, ...parsed.map((item) => ({ ...item, id: crypto.randomUUID() }))]);
                    setCsv('');
                    setQuestionPage(1);
                    setImportNotice('Imported ' + parsed.length + ' questions.');
                  }}>Import questions</button>
                  {importNotice && <p role="status" className="text-sm">{importNotice}</p>}
                </details>
                {pagedQuestions.map((question, index) => (
                  <div key={question.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                    <label className="block">Question {startIdx + index + 1}
                      <textarea className={field} value={question.question} onChange={(event) => updateQuestion(question.id, { question: event.target.value })} />
                    </label>
                    {question.options.map((option, optionIndex) => (
                      <div key={optionIndex} className="flex items-center gap-2">
                        <input type="radio" name={question.id} aria-label={'Mark option ' + (optionIndex + 1) + ' correct'} checked={question.correctIndex === optionIndex} onChange={() => updateQuestion(question.id, { correctIndex: optionIndex })} />
                        <input className={field} aria-label={'Option ' + (optionIndex + 1)} placeholder={'Option ' + (optionIndex + 1)} value={option}
                          onChange={(event) => updateQuestion(question.id, { options: question.options.map((entry, i) => i === optionIndex ? event.target.value : entry) })} />
                      </div>
                    ))}
                    <button type="button" className={button} onClick={() => setQuestions((current) => current.filter((entry) => entry.id !== question.id))}>Remove question</button>
                  </div>
                ))}
                <p className="text-sm text-slate-500">Select the radio button beside the correct answer.</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    className={button}
                    onClick={() => {
                      const nextTotal = questions.length + 1;
                      setQuestions((current) => [...current, newQuestion()]);
                      setQuestionPage(Math.ceil(nextTotal / perPage));
                    }}
                  >
                    + Add question
                  </button>
                </div>
                {questions.length > 0 && renderPagerAndSave('bottom')}
              </fieldset>
            );
          })()}
        </div>}
        {step === 2 && <p>{mode === 'combined' ? `Custom Combination (${customSummary})` : modes[mode]}{hasQuiz ? ' · ' + questions.length + ' questions' : ''}{file && hasDoc ? ' · ' + file.name : ''}</p>}
        <p className="break-words rounded-lg bg-indigo-500/10 p-3 text-sm font-semibold" aria-live="polite">{preview}</p>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <footer className="flex justify-end gap-2">
          {step > 0 && <button type="button" className={button} disabled={saving} onClick={() => { setError(''); setStep(step - 1); }}>Back</button>}
          <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={saving}>{saving ? 'Publishing…' : step === 2 ? 'Publish' : 'Continue'}</button>
        </footer>
      </form>

      {confirmDiscardOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Discard unsaved lesson upload"
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-3 text-slate-900 dark:text-slate-100">
            <h3 className="text-sm font-extrabold">
              {saving ? 'Upload in progress' : 'Discard unsaved upload?'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {saving
                ? 'Publishing is currently in progress. Closing now will discard unsaved changes.'
                : 'You have unsaved upload files or lesson fields. Are you sure you want to close without publishing?'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose();
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                Discard &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// src/services/theaterSync.js
import { DEFAULT_STUDENT_ID } from './dbClient';

const PDF_PROGRESS_LS_KEY = 'cognira_pdf_progress_v1';
let memoryVideoNotes = [];
let memoryPdfPageProgress = {};

function readPdfProgressStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(PDF_PROGRESS_LS_KEY);
      if (raw) return { ...JSON.parse(raw), ...memoryPdfPageProgress };
    }
  } catch {
    // ignore storage errors
  }
  return memoryPdfPageProgress;
}

function writePdfProgressStorage(map) {
  memoryPdfPageProgress = map;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PDF_PROGRESS_LS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage errors
  }
}

export function getCachedPdfPageProgress(
  pdfId,
  totalPages = 1,
  studentId = DEFAULT_STUDENT_ID
) {
  const store = readPdfProgressStorage();
  const key = `${studentId}::${pdfId}`;
  const existing = store[key];
  if (!existing) {
    return { readPages: [], totalPages: Math.max(1, Number(totalPages) || 1), lastPage: 1 };
  }
  return {
    readPages: Array.isArray(existing.readPages) ? existing.readPages : [],
    totalPages: Math.max(1, Number(existing.totalPages || totalPages || 1)),
    lastPage: Math.max(1, Number(existing.lastPage || 1)),
    updatedAt: existing.updatedAt,
  };
}

async function callGateway(payload) {
  try {
    const res = await fetch('/api/db-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = await res.json();
    if (data && data.fallback) return null;
    return data;
  } catch {
    return null;
  }
}

export async function listVideoNotes(
  videoId,
  studentId = DEFAULT_STUDENT_ID,
  courseId = null
) {
  const res = await callGateway({
    action: 'list_video_notes',
    userId: studentId,
    studentId,
    courseId,
    lectureId: videoId,
    videoId,
  });
  if (res?.ok && Array.isArray(res.notes)) return res.notes;
  return memoryVideoNotes.filter((n) => {
    const nUser = n.userId || n.studentId;
    const nLecture = n.lectureId || n.videoId;
    if (nUser !== studentId) return false;
    if (courseId && n.courseId && n.courseId !== courseId) return false;
    if (videoId && nLecture !== videoId) return false;
    return true;
  });
}

export async function getLectureNote({
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  lectureId = 'general',
}) {
  const noteKey = `${userId}::${courseId}::${lectureId}`;
  const res = await callGateway({
    action: 'get_lecture_note',
    userId,
    courseId,
    lectureId,
  });
  if (res?.ok) return res.note || null;
  return (
    memoryVideoNotes.find(
      (n) =>
        n.noteKey === noteKey ||
        ((n.userId || n.studentId) === userId &&
          (n.courseId || 'general') === courseId &&
          (n.lectureId || n.videoId) === lectureId)
    ) || null
  );
}

export async function saveLectureNote({
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  lectureId = 'general',
  title = 'Lecture Note',
  content = '',
  strokesJson = [],
  timestampLabel = '00:00',
}) {
  const noteKey = `${userId}::${courseId}::${lectureId}`;
  const payload = {
    action: 'save_lecture_note',
    userId,
    courseId,
    lectureId,
    title,
    content,
    strokesJson,
    timestampLabel,
  };
  const res = await callGateway(payload);
  if (res?.ok && res.note) return res.note;

  const id = `lnote-${noteKey}`;
  const record = {
    id,
    noteKey,
    userId,
    studentId: userId,
    courseId,
    lectureId,
    videoId: lectureId,
    title: String(title || 'Lecture Note').trim() || 'Lecture Note',
    content: String(content || ''),
    strokesJson: Array.isArray(strokesJson) ? strokesJson : [],
    timestampLabel,
    updatedAt: new Date().toISOString(),
  };
  const idx = memoryVideoNotes.findIndex((n) => n.id === id || n.noteKey === noteKey);
  if (idx >= 0) memoryVideoNotes[idx] = record;
  else memoryVideoNotes = [record, ...memoryVideoNotes];
  return record;
}

export function clearMemoryVideoNotesForTest() {
  memoryVideoNotes = [];
}

export async function saveVideoNote(note, studentId = DEFAULT_STUDENT_ID) {
  const courseId = note?.courseId || 'general';
  const lectureId = note?.lectureId || note?.videoId || 'default-video';
  const noteKey = `${studentId}::${courseId}::${lectureId}`;
  const res = await callGateway({
    action: 'save_video_note',
    userId: studentId,
    studentId,
    courseId,
    lectureId,
    note,
  });
  if (res?.ok && res.note) return res.note;

  const id = note?.id || `vnote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const record = {
    id,
    noteKey,
    userId: studentId,
    studentId,
    courseId,
    lectureId,
    videoId: lectureId,
    title: String(note?.title || 'Untitled Note').trim() || 'Untitled Note',
    content: String(note?.content || ''),
    strokesJson: Array.isArray(note?.strokesJson) ? note.strokesJson : [],
    timestampLabel: note?.timestampLabel || '00:00',
    updatedAt: new Date().toISOString(),
  };
  const idx = memoryVideoNotes.findIndex((n) => n.id === id);
  if (idx >= 0) memoryVideoNotes[idx] = record;
  else memoryVideoNotes = [record, ...memoryVideoNotes];
  return record;
}

export async function deleteVideoNote(noteId) {
  const res = await callGateway({ action: 'delete_video_note', noteId });
  if (res?.ok) return true;
  memoryVideoNotes = memoryVideoNotes.filter((n) => n.id !== noteId);
  return true;
}

export async function getPdfPageProgress(pdfId, totalPages = 1, studentId = DEFAULT_STUDENT_ID) {
  const res = await callGateway({ action: 'get_pdf_page_progress', studentId, pdfId, totalPages });
  if (res?.ok && res.progress) return res.progress;
  return getCachedPdfPageProgress(pdfId, totalPages, studentId);
}

export async function markPdfPageRead(pdfId, pageNumber, totalPages = 1, studentId = DEFAULT_STUDENT_ID) {
  const store = readPdfProgressStorage();
  const key = `${studentId}::${pdfId}`;
  const existing = store[key] || { readPages: [], totalPages, lastPage: 1 };
  const set = new Set(existing.readPages || []);
  const safePage = Math.max(1, Number(pageNumber) || 1);
  set.add(safePage);
  const updated = {
    readPages: Array.from(set).sort((a, b) => a - b),
    totalPages: Math.max(Number(totalPages || 1), set.size),
    lastPage: safePage,
    updatedAt: new Date().toISOString(),
  };
  writePdfProgressStorage({ ...store, [key]: updated });

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('cognira-pdf-progress-updated', {
        detail: { pdfId, studentId, progress: updated },
      })
    );
  }

  const res = await callGateway({
    action: 'save_pdf_page_progress',
    studentId,
    pdfId,
    pageNumber: safePage,
    totalPages,
  });
  if (res?.ok && res.progress) return res.progress;
  return updated;
}

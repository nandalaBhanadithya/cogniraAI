// src/components/CourseStructureTree.jsx
import React, { useState, useRef } from 'react';
import {
  Folder,
  FolderPlus,
  Plus,
  Eye,
  Pencil,
  Video,
  FileText,
  ClipboardCheck,
  Settings,
  Trash2,
  Link2,
  UploadCloud,
  BrainCircuit,
  Award,
  Lock,
} from 'lucide-react';
import ActionOverflowMenu from './ActionOverflowMenu';
import { resolveVideoLink } from '../utils/videoLinkResolver';
import { getCourseExamConfig } from '../services/courseExamSampler';
import { DEFAULT_SCORE_BANDS, normalizeScoreBands } from '../services/gatingEngine';
import {
  updatePlaylistDetails,
  getCourseBrandingConfig,
  saveCourseBrandingConfig,
  resizeBrandLogoImage,
  normalizeBrandingConfig,
} from '../services/playlistClient';

function resolveLessonIndexCode(lecture, modIndex, lecIndex) {
  const modNum = String(lecture?.moduleNumber || lecture?.modNumber || modIndex + 1).trim();
  const explicitCode = String(lecture?.code || '').trim();
  if (/^\d+\.\d+$/.test(explicitCode) && explicitCode.startsWith(`${modNum}.`)) {
    return explicitCode;
  }
  return `${modNum}.${lecIndex + 1}`;
}

export default function CourseStructureTree({
  course,
  modules = [],
  courseItems = [],
  isTeacher = true,
  onRenameModule,
  onUpdateUnlockRule,
  onUpdateCourseCompletion,
  onDeleteModule,
  onOpenAddVideo,
  onOpenAddSubLecture,
  onOpenAddAssignment,
  onOpenUploadPdf,
  onOpenPreviewLesson,
  onOpenEditLesson,
  onOpenLessonNotes,
  onOpenLessonMcqs,
  onOpenPreviewMcqs,
  onOpenCreateModuleQuiz,
  onOpenCourseExam,
  onDeleteLesson,
  onAddModule,
}) {
  // 100% of hooks unconditionally at the top
  const [renamingModuleId, setRenamingModuleId] = useState(null);
  const [renameModuleTitle, setRenameModuleTitle] = useState('');
  const [showAddModuleForm, setShowAddModuleForm] = useState(false);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const unlockSelectRefs = useRef({});

  const cid = course?.id || course?._id || '';

  const handleCreateModule = async (e) => {
    e.preventDefault();
    if (!newModuleTitle.trim()) return;
    await onAddModule?.(cid, newModuleTitle.trim());
    setNewModuleTitle('');
    setShowAddModuleForm(false);
  };

  const [showAssessmentControls, setShowAssessmentControls] = useState(false);
  const [courseLockAnswers, setCourseLockAnswers] = useState(() =>
    course?.lock_answers !== undefined ? Boolean(course.lock_answers) : true
  );
  const [courseScoreBands, setCourseScoreBands] = useState(() =>
    normalizeScoreBands(course?.score_bands || course?.scoreBands || DEFAULT_SCORE_BANDS)
  );
  const [savingAssessment, setSavingAssessment] = useState(false);
  const [showBrandingControls, setShowBrandingControls] = useState(false);
  const [brandingCfg, setBrandingCfg] = useState(() =>
    getCourseBrandingConfig(course?.id || course?._id || '')
  );
  const [savingBranding, setSavingBranding] = useState(false);

  const handleSaveBranding = async () => {
    const cid = course?.id || course?._id || '';
    setSavingBranding(true);
    const saved = await saveCourseBrandingConfig(cid, brandingCfg, 'teacher');
    setBrandingCfg(saved);
    setSavingBranding(false);
    setShowBrandingControls(false);
  };

  const handleSaveCourseAssessment = async () => {
    const cid = course?.id || course?._id;
    if (!cid) return;
    setSavingAssessment(true);
    await updatePlaylistDetails({
      playlistId: cid,
      title: course?.title,
      lockAnswers: courseLockAnswers,
      scoreBands: normalizeScoreBands(courseScoreBands),
      userRole: 'teacher',
    });
    setSavingAssessment(false);
    setShowAssessmentControls(false);
  };

  return (
    <div className="space-y-4">
      {/* Course Header */}
      <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {course?.title || 'Course'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
              {course?.description || 'Structured video modules & grounded PDF quizzes'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {isTeacher && (
              <>
                <button
                  type="button"
                  onClick={() => setShowAssessmentControls((s) => !s)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <Lock className="w-3 h-3 text-indigo-500" />
                  <span>Assessment Controls</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBrandingControls((s) => !s)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <Award className="w-3 h-3 text-amber-500" />
                  <span>Branding</span>
                </button>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>Pass %</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    aria-label="Course required completion percentage"
                    value={Number(course?.required_completion_percentage ?? course?.requiredCompletionPercentage ?? 100)}
                    onChange={(e) =>
                      onUpdateCourseCompletion?.(
                        course?.id || course?._id,
                        Math.max(0, Math.min(100, Number(e.target.value) || 0))
                      )
                    }
                    className="w-14 px-1.5 py-0.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-center"
                  />
                </label>
              </>
            )}
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 shrink-0">
              {courseItems.length} {courseItems.length === 1 ? 'Lecture' : 'Lectures'}
            </span>
          </div>
        </div>

        {isTeacher && showBrandingControls && (
          <div
            data-testid="course-branding-controls"
            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-slate-800 dark:text-slate-200">
                Brand Logo &amp; Watermark Policy
              </p>
              <button
                type="button"
                disabled={savingBranding}
                onClick={handleSaveBranding}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold cursor-pointer"
              >
                {savingBranding ? 'Saving...' : 'Save Branding'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Brand Logo (max 200px height)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Upload brand logo"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const dataUrl = await resizeBrandLogoImage(f, 200).catch(() => '');
                    if (dataUrl) {
                      setBrandingCfg((prev) => ({ ...prev, logoDataUrl: dataUrl }));
                    }
                  }}
                  className="w-full text-[11px]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Watermark Text
                </label>
                <input
                  type="text"
                  value={brandingCfg.watermarkText}
                  onChange={(e) =>
                    setBrandingCfg((prev) => ({ ...prev, watermarkText: e.target.value }))
                  }
                  placeholder="cogniraAI"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Watermark Position
                </label>
                <select
                  aria-label="Watermark position"
                  value={brandingCfg.watermarkPosition}
                  onChange={(e) =>
                    setBrandingCfg((prev) => ({
                      ...prev,
                      watermarkPosition: e.target.value,
                      logoPosition: e.target.value,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <option value="center">Center</option>
                  <option value="top-left">Top Left</option>
                  <option value="top-right">Top Right</option>
                  <option value="bottom-right">Bottom Right</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Watermark Opacity ({brandingCfg.opacity})
                </label>
                <input
                  type="range"
                  min={0.12}
                  max={0.25}
                  step={0.01}
                  value={brandingCfg.opacity}
                  onChange={(e) =>
                    setBrandingCfg((prev) =>
                      normalizeBrandingConfig({ ...prev, opacity: Number(e.target.value) })
                    )
                  }
                  className="w-full accent-indigo-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandingCfg.apply_to_certificate}
                  onChange={(e) =>
                    setBrandingCfg((prev) => ({ ...prev, apply_to_certificate: e.target.checked }))
                  }
                />
                <span>Apply to Certificates</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandingCfg.apply_to_content}
                  onChange={(e) =>
                    setBrandingCfg((prev) => ({ ...prev, apply_to_content: e.target.checked }))
                  }
                />
                <span>Apply to Student Video &amp; Document Viewers</span>
              </label>
            </div>

            {/* Live Mini-Preview */}
            <div className="relative h-20 rounded-lg bg-slate-900 text-white overflow-hidden flex items-center justify-center border border-slate-800">
              <span className="text-[11px] text-slate-400">Live Watermark Mini-Preview</span>
              <div
                aria-hidden="true"
                style={{ opacity: brandingCfg.opacity }}
                className={`pointer-events-none select-none absolute flex items-center gap-1.5 ${
                  brandingCfg.watermarkPosition === 'top-left'
                    ? 'top-2 left-2'
                    : brandingCfg.watermarkPosition === 'top-right'
                    ? 'top-2 right-2'
                    : brandingCfg.watermarkPosition === 'bottom-right'
                    ? 'bottom-2 right-2'
                    : 'inset-0 justify-center'
                }`}
              >
                {brandingCfg.logoDataUrl && (
                  <img src={brandingCfg.logoDataUrl} alt="" className="h-6 object-contain" />
                )}
                {brandingCfg.watermarkText && (
                  <span className="font-mono font-bold text-xs">{brandingCfg.watermarkText}</span>
                )}
              </div>
            </div>
          </div>
        )}

        {isTeacher && showAssessmentControls && (
          <div
            data-testid="course-assessment-controls"
            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={courseLockAnswers}
                  onChange={(e) => setCourseLockAnswers(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Lock Answers Mode for Students (Hide answer keys &amp; explanations)</span>
              </label>
              <button
                type="button"
                disabled={savingAssessment}
                onClick={handleSaveCourseAssessment}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold cursor-pointer"
              >
                {savingAssessment ? 'Saving...' : 'Save Assessment Policy'}
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Score-Band Workflows
              </p>
              {courseScoreBands.map((band, bIdx) => (
                <div
                  key={band.id || bIdx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  <div className="sm:col-span-2 flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      aria-label={`Band ${bIdx + 1} min %`}
                      value={band.minPct}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setCourseScoreBands((prev) =>
                          prev.map((x, i) => (i === bIdx ? { ...x, minPct: val } : x))
                        );
                      }}
                      className="w-12 px-1.5 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    />
                    <span>-</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      aria-label={`Band ${bIdx + 1} max %`}
                      value={band.maxPct}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setCourseScoreBands((prev) =>
                          prev.map((x, i) => (i === bIdx ? { ...x, maxPct: val } : x))
                        );
                      }}
                      className="w-12 px-1.5 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    />
                  </div>
                  <input
                    type="text"
                    value={band.title}
                    onChange={(e) =>
                      setCourseScoreBands((prev) =>
                        prev.map((x, i) => (i === bIdx ? { ...x, title: e.target.value } : x))
                      )
                    }
                    placeholder="Path title"
                    className="sm:col-span-3 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                  />
                  <input
                    type="text"
                    value={band.guidance}
                    onChange={(e) =>
                      setCourseScoreBands((prev) =>
                        prev.map((x, i) => (i === bIdx ? { ...x, guidance: e.target.value } : x))
                      )
                    }
                    placeholder="Guidance"
                    className="sm:col-span-4 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px]"
                  />
                  <select
                    value={band.action}
                    onChange={(e) =>
                      setCourseScoreBands((prev) =>
                        prev.map((x, i) => (i === bIdx ? { ...x, action: e.target.value } : x))
                      )
                    }
                    className="sm:col-span-3 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                  >
                    <option value="lock">Lock Advancement</option>
                    <option value="unlock_with_revision">Unlock + Revision</option>
                    <option value="unlock">Unlock Next / Bonus</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Indented Module -> Lesson Tree */}
      {modules.length === 0 && courseItems.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 italic">
          No modules or lectures added yet.
        </p>
      ) : (
        <div className="space-y-4">
          {modules.map((mod, modIdx) => {
            const lectures = Array.isArray(mod.lectures) ? mod.lectures : [];
            const displayModNum = String(mod.number || modIdx + 1);
            return (
              <div
                key={mod.id}
                data-testid={`main-module-folder-${mod.id}`}
                data-crush-source
                className="space-y-1.5"
              >
                {/* Module Header Row */}
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {renamingModuleId === mod.id ? (
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <input
                        type="text"
                        value={renameModuleTitle}
                        onChange={(e) => setRenameModuleTitle(e.target.value)}
                        aria-label="Rename main module"
                        className="flex-1 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-indigo-500 text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!renameModuleTitle.trim()) return;
                          await onRenameModule?.(mod.id, renameModuleTitle.trim());
                          setRenamingModuleId(null);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {displayModNum}. {mod.title}
                      </span>
                    </div>
                  )}

                  {isTeacher && (
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        title="Required completion % to mark module complete"
                        aria-label={`Required completion percentage for ${mod.title}`}
                        value={Number(mod.required_completion_percentage ?? mod.requiredCompletionPercentage ?? 100)}
                        onChange={(e) =>
                          onUpdateUnlockRule?.(
                            mod.id,
                            'required_pct',
                            Math.max(0, Math.min(100, Number(e.target.value) || 0))
                          )
                        }
                        className="w-14 px-1.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-center text-slate-700 dark:text-slate-200"
                      />

                      <select
                        ref={(el) => {
                          unlockSelectRefs.current[mod.id] = el;
                        }}
                        aria-label={`Unlock rule for ${mod.title}`}
                        value={mod.unlockRule?.type || 'none'}
                        onChange={(e) => onUpdateUnlockRule?.(mod.id, e.target.value)}
                        className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <option value="none">Always Open</option>
                        <option value="mastery">&gt;60% Prior Mastery</option>
                        <option value="date">Scheduled Drip Date</option>
                      </select>

                      {mod.unlockRule?.type === 'date' && (
                        <input
                          type="datetime-local"
                          aria-label={`Drip unlock date for ${mod.title}`}
                          value={String(mod.unlockRule.unlockAt || '').slice(0, 16)}
                          onChange={(e) =>
                            onUpdateUnlockRule?.(mod.id, 'date_value', e.target.value)
                          }
                          className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px]"
                        />
                      )}

                      {isTeacher && (
                        <button
                          type="button"
                          data-testid={`edit-module-btn-${mod.id}`}
                          onClick={() => {
                            setRenamingModuleId(mod.id);
                            setRenameModuleTitle(mod.title);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-amber-500" />
                          <span>Edit</span>
                        </button>
                      )}

                      <ActionOverflowMenu
                        ariaLabel={`Module actions for ${mod.title}`}
                        menuTestId={`module-menu-${mod.id}`}
                        alwaysVisible={true}
                        items={[
                          {
                            label: 'Edit Module',
                            icon: Pencil,
                            onClick: () => {
                              setRenamingModuleId(mod.id);
                              setRenameModuleTitle(mod.title);
                            },
                          },
                          {
                            label: 'Add Video',
                            icon: Video,
                            onClick: () => onOpenAddVideo?.(mod),
                          },
                          {
                            label: 'Add Sub-Lecture',
                            icon: Plus,
                            onClick: () => onOpenAddSubLecture?.(mod),
                          },
                          {
                            label: '+ Create Manual Quiz',
                            icon: BrainCircuit,
                            onClick: () => onOpenCreateModuleQuiz?.(mod),
                          },
                          {
                            label: 'Add Assignment',
                            icon: ClipboardCheck,
                            onClick: () => onOpenAddAssignment?.(mod),
                          },
                          {
                            label: 'Upload PDF to Module',
                            icon: FileText,
                            onClick: () => onOpenUploadPdf?.(mod),
                          },
                          {
                            label: 'Module Settings',
                            icon: Settings,
                            onClick: () => unlockSelectRefs.current[mod.id]?.focus(),
                          },
                          {
                            label: 'Delete Module',
                            icon: Trash2,
                            destructive: true,
                            crushPreviewTitle: mod.title,
                            onClick: () => onDeleteModule?.(mod),
                          },
                        ]}
                      />
                    </div>
                  )}
                </div>

                {/* Indented Tree Connector & Lesson Rows */}
                <div className="ml-3 pl-4 border-l-2 border-slate-200 dark:border-slate-800 space-y-1.5">
                  {lectures.map((it, lecIdx) => {
                    const iid = it.id || it._id;
                    const lessonCode = resolveLessonIndexCode(
                      { ...it, moduleNumber: displayModNum },
                      modIdx,
                      lecIdx
                    );
                    const mcqLen = Math.max(
                      Array.isArray(it.cached_mcqs) ? it.cached_mcqs.length : 0,
                      Array.isArray(it.mcqBank) ? it.mcqBank.length : 0
                    );
                    const resolvedVid = resolveVideoLink(it.embedUrl || it.video_url || '');
                    const rawProvider = String(
                      it.providerType || (resolvedVid.valid ? resolvedVid.providerLabel : '') || ''
                    ).trim();
                    const hasVideo =
                      Boolean(String(it.embedUrl || it.video_url || '').trim()) &&
                      it.content_type !== 'document' &&
                      it.content_type !== 'quiz';
                    const hasNotes = Boolean(String(it.attached_notes || it.lectureNotes || '').trim());
                    const hasDoc = Boolean(
                      it.primary_document ||
                        it.primaryDocument ||
                        it.attached_pdf_id ||
                        (Array.isArray(it.attachedPdfs) && it.attachedPdfs.length > 0)
                    );
                    const isStandaloneQuiz =
                      it.content_type === 'quiz' ||
                      it.kind === 'quiz' ||
                      it.type === 'quiz' ||
                      (!hasVideo && !hasDoc && !hasNotes && (mcqLen > 0 || Boolean(it.quizTitle)));
                    const providerLabel =
                      hasVideo && rawProvider && rawProvider.toLowerCase() !== 'none'
                        ? rawProvider
                        : '';
                    const durLabel = hasVideo ? it.duration || it.video_metadata?.duration || '10:00' : '';
                    const metaParts = [
                      providerLabel || (hasVideo ? 'Video' : null),
                      durLabel || null,
                      hasDoc ? `${String(it.primary_document?.type || 'PDF').toUpperCase()} Attached` : null,
                      hasNotes ? 'Notes Attached' : null,
                      isStandaloneQuiz ? 'Standalone Quiz' : null,
                      mcqLen > 0 || isStandaloneQuiz ? `${mcqLen} MCQs` : null,
                    ].filter(Boolean);

                    return (
                      <div
                        key={iid}
                        data-testid={`lecture-row-${iid}`}
                        data-crush-source
                        className="group relative pl-3 pr-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-slate-700 flex items-center justify-between gap-3 transition-colors"
                      >
                        {/* Horizontal branch connector tick */}
                        <span
                          aria-hidden="true"
                          className="absolute -left-4 top-1/2 w-3.5 h-0.5 bg-slate-200 dark:bg-slate-800"
                        />

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">
                                {lessonCode}
                              </span>
                              {it.title}
                            </span>
                            {isStandaloneQuiz && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                                Standalone Quiz
                              </span>
                            )}
                            {hasNotes && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold shrink-0">
                                Notes
                              </span>
                            )}
                            {it.isFreePreview && hasVideo && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                                Free Preview
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {metaParts.length > 0 ? metaParts.join(' • ') : 'Lesson'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenPreviewLesson?.(it)}
                            aria-label={`Preview ${it.title}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                            <span>Preview</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEditLesson?.(it, mod, 'link')}
                            aria-label={`Edit & Notes ${it.title}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                          >
                            <Pencil className="w-3 h-3 text-amber-500 dark:text-amber-400" />
                            <span>Edit</span>
                          </button>

                          {isTeacher && (
                            <ActionOverflowMenu
                              ariaLabel={`Lesson actions for ${it.title}`}
                              menuTestId={`lesson-menu-${iid}`}
                              items={[
                                {
                                  label: 'Edit Lesson',
                                  icon: Pencil,
                                  onClick: () => onOpenEditLesson?.(it, mod),
                                },
                                {
                                  label: 'Change Video Link',
                                  icon: Link2,
                                  onClick: () => onOpenEditLesson?.(it, mod, 'link'),
                                },
                                {
                                  label: 'Replace Video',
                                  icon: UploadCloud,
                                  onClick: () => onOpenEditLesson?.(it, mod, 'upload'),
                                },
                                {
                                  label: 'Add Notes / Attach PDF',
                                  icon: FileText,
                                  onClick: () => onOpenLessonNotes?.(it),
                                },
                                {
                                  label: mcqLen > 0 ? 'Manage MCQs' : 'Create Quiz',
                                  icon: BrainCircuit,
                                  onClick: () => onOpenLessonMcqs?.(it),
                                },
                                {
                                  label: 'Preview MCQs',
                                  icon: Eye,
                                  onClick: () => onOpenPreviewMcqs?.(it),
                                },
                                {
                                  label: 'Delete Lesson',
                                  icon: Trash2,
                                  destructive: true,
                                  crushPreviewTitle: it.title,
                                  onClick: () => onDeleteLesson?.(it),
                                },
                              ]}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Terminal Branch Action: + Add Lesson */}
                  {isTeacher && (
                    <div className="relative pl-3 pt-0.5">
                      <span
                        aria-hidden="true"
                        className="absolute -left-4 top-1/2 w-3.5 h-0.5 bg-slate-200 dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => onOpenAddSubLecture?.(mod)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Lesson</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Single Structural Bottom Action: + Add Module */}
      {isTeacher &&
        (showAddModuleForm ? (
          <form
            onSubmit={handleCreateModule}
            className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-500/40 flex items-center gap-2"
          >
            <input
              type="text"
              required
              value={newModuleTitle}
              onChange={(e) => setNewModuleTitle(e.target.value)}
              placeholder="Main Module Title (e.g. 2 Data Structures)"
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
            />
            <button
              type="button"
              onClick={() => setShowAddModuleForm(false)}
              className="px-2 py-1 text-xs text-slate-500 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1 rounded-lg bg-amber-600 text-white text-xs font-bold cursor-pointer"
            >
              Create Module
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setShowAddModuleForm(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>+ Add Module</span>
          </button>
        ))}

      {/* Pinned Terminal Module Slot: Final Course Exam */}
      {(() => {
        const examCfg = getCourseExamConfig(cid);
        return (
          <div
            data-testid={`final-course-exam-card-${cid}`}
            className="p-4 rounded-2xl bg-gradient-to-r from-indigo-500/10 via-purple-500/10 to-transparent border border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span aria-hidden="true">🎓</span>
                <span>Final Course Exam</span>
              </p>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                All Modules (Proportional) • {examCfg.targetCount} MCQs • {examCfg.timeLimitMinutes} Mins • &gt;60% Pass
              </p>
            </div>
            {isTeacher && (
              <button
                type="button"
                onClick={() => onOpenCourseExam?.(course)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0 transition-colors"
              >
                <Award className="w-3.5 h-3.5" />
                <span>Configure / Generate Course Exam</span>
              </button>
            )}
          </div>
        );
      })()}
    </div>
  );
}
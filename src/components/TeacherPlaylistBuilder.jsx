// src/components/TeacherPlaylistBuilder.jsx
import React, { useState, useEffect } from 'react';
import {
  ListVideo,
  Plus,
  FileText,
  Sparkles,
  Users,
  Check,
  RefreshCw,
  Video,
  X,
  Loader2,
  Layers,
} from 'lucide-react';
import {
  DEMO_STUDENTS,
  listTeacherPlaylists,
  createPlaylist,
  addPlaylistItem,
  updatePlaylistItemVideo,
  assignPlaylistToStudents,
  generateLessonMcqs,
  getDocumentChunks,
} from '../services/playlistClient';
import { getCachedMaterials } from '../services/dbClient';

export default function TeacherPlaylistBuilder({ userRole = 'teacher' }) {
  const isTeacher = userRole === 'teacher';
  const [store, setStore] = useState(() => listTeacherPlaylists());
  const [materials, setMaterials] = useState(() => getCachedMaterials());
  const [toast, setToast] = useState(null);

  // Create Playlist form
  const [plTitle, setPlTitle] = useState('');
  const [plDesc, setPlDesc] = useState('');

  // Add Lesson Item modal/panel per playlist
  const [activePlForItem, setActivePlForItem] = useState(null);
  const [itemCode, setItemCode] = useState('1.3');
  const [itemTitle, setItemTitle] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoDesc, setVideoDesc] = useState('');
  const [videoTags, setVideoTags] = useState('');
  const [videoDuration, setVideoDuration] = useState('12:00');
  const [selectedChunks, setSelectedChunks] = useState([]);

  // Chunk Selector Modal
  const [chunkModalOpen, setChunkModalOpen] = useState(false);
  const [chunkDocId, setChunkDocId] = useState(() => getCachedMaterials()[0]?.id || '');
  const [availableChunks, setAvailableChunks] = useState([]);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [generatingItemId, setGeneratingItemId] = useState(null);
  const [editingVideoItemId, setEditingVideoItemId] = useState(null);
  const [editingVideoUrl, setEditingVideoUrl] = useState('');

  const refreshStore = () => {
    setStore(listTeacherPlaylists());
    setMaterials(getCachedMaterials());
  };

  useEffect(() => {
    if (!chunkModalOpen || !chunkDocId) return;
    setLoadingChunks(true);
    getDocumentChunks({ documentId: chunkDocId, userRole }).then((res) => {
      setAvailableChunks(res.chunks || []);
      setLoadingChunks(false);
    });
  }, [chunkModalOpen, chunkDocId, userRole]);

  if (!isTeacher) return null;

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleCreatePlaylist = async (e) => {
    e.preventDefault();
    if (!plTitle.trim()) return;
    await createPlaylist({ title: plTitle, description: plDesc, userRole });
    setPlTitle('');
    setPlDesc('');
    refreshStore();
    showToast(`Created playlist "${plTitle.trim()}"`);
  };

  const handleToggleChunkSelection = (chunk) => {
    const cid = chunk._id || chunk.chunk_id;
    setSelectedChunks((prev) => {
      const exists = prev.some((c) => (c.chunk_id || c._id) === cid);
      if (exists) return prev.filter((c) => (c.chunk_id || c._id) !== cid);
      return [
        ...prev,
        {
          ...chunk,
          document_id: chunk.document_id || chunkDocId,
          chunk_id: cid,
          pageRef: chunk.pageRef || `Page ${chunk.page_number || 1}`,
          chunk_index: chunk.chunk_index ?? 0,
          preview: String(chunk.preview || chunk.text || '').slice(0, 260),
        },
      ];
    });
  };

  const handleAddLessonItem = async (e) => {
    e.preventDefault();
    if (!activePlForItem || !itemTitle.trim()) return;

    await addPlaylistItem({
      playlistId: activePlForItem,
      code: itemCode,
      title: itemTitle.trim(),
      videoUrl: videoUrl.trim(),
      videoMetadata: {
        title: itemTitle.trim(),
        description: videoDesc.trim(),
        tags: videoTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        duration: videoDuration.trim() || '12:00',
      },
      selectedChunks,
      userRole,
    });

    setActivePlForItem(null);
    setItemTitle('');
    setVideoUrl('');
    setVideoDesc('');
    setVideoTags('');
    setSelectedChunks([]);
    refreshStore();
    showToast(`Added lesson ${itemCode} "${itemTitle.trim()}"`);
  };

  const handleToggleStudentAssignment = async (playlistId, studentId) => {
    const currentIds = (store.assignments || [])
      .filter((a) => a.playlist_id === playlistId)
      .map((a) => a.student_id);
    const nextIds = currentIds.includes(studentId)
      ? currentIds.filter((id) => id !== studentId)
      : [...currentIds, studentId];

    await assignPlaylistToStudents({ playlistId, studentIds: nextIds, userRole });
    refreshStore();
    showToast('Updated student assignments.');
  };

  const handleGenerateMcqs = async (itemId, regenerate = false) => {
    setGeneratingItemId(itemId);
    const res = await generateLessonMcqs({ itemId, regenerate, userRole });
    setGeneratingItemId(null);
    refreshStore();
    showToast(`Generated ${res.mcqs?.length || 0} grounded MCQs for lesson.`);
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-6">
      {toast && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 dark:bg-slate-800 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center space-x-2 border border-slate-700 text-xs font-semibold">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      <div className="flex items-center space-x-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <ListVideo className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            Course Manager &amp; Module Builder
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create numbered lessons, attach videos & specific PDF chunks, generate topic MCQs, and assign to students.
          </p>
        </div>
      </div>

      {/* Create New Playlist Form */}
      <form
        onSubmit={handleCreatePlaylist}
        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-4">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Playlist Title
          </label>
          <input
            type="text"
            required
            value={plTitle}
            onChange={(e) => setPlTitle(e.target.value)}
            placeholder="e.g. Python, Data Engineering"
            className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="md:col-span-6">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Description
          </label>
          <input
            type="text"
            value={plDesc}
            onChange={(e) => setPlDesc(e.target.value)}
            placeholder="Short curriculum overview..."
            className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create</span>
          </button>
        </div>
      </form>

      {/* Playlists List */}
      <div className="space-y-5">
        {(store.playlists || []).map((pl) => {
          const plId = pl.id || pl._id;
          const plItems = (store.items || []).filter((it) => it.playlist_id === plId);
          const assignedIds = (store.assignments || [])
            .filter((a) => a.playlist_id === plId)
            .map((a) => a.student_id);

          return (
            <div
              key={plId}
              className="p-5 rounded-3xl bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                    {pl.title}
                  </h3>
                  {pl.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {pl.description}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActivePlForItem(activePlForItem === plId ? null : plId);
                    setItemCode(`1.${plItems.length + 1}`);
                    setSelectedChunks([]);
                  }}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:border-indigo-400 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Lesson Module</span>
                </button>
              </div>

              {/* Assign to Students Selector */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center space-x-1 mr-1">
                  <Users className="w-3.5 h-3.5" />
                  <span>Assign to Students:</span>
                </span>
                {DEMO_STUDENTS.map((st) => {
                  const isAssigned = assignedIds.includes(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleToggleStudentAssignment(plId, st.id)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        isAssigned
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {isAssigned ? '✓ ' : ''}
                      {st.name}
                    </button>
                  );
                })}
              </div>

              {/* Add Lesson Form */}
              {activePlForItem === plId && (
                <form
                  onSubmit={handleAddLessonItem}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Code
                      </label>
                      <input
                        type="text"
                        required
                        value={itemCode}
                        onChange={(e) => setItemCode(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Lesson Title
                      </label>
                      <input
                        type="text"
                        required
                        value={itemTitle}
                        onChange={(e) => setItemTitle(e.target.value)}
                        placeholder="e.g. Intro to Python and Data Structures"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Video URL (Google Drive Share Link / YouTube / MP4)
                      </label>
                      <input
                        type="text"
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                        placeholder="https://drive.google.com/file/d/.../view?usp=sharing"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                      />
                      <p className="text-[10px] text-amber-700 dark:text-amber-300 mt-1">
                        Ensure Google Drive video sharing is set to &apos;Anyone with the link&apos; so students can play it.
                      </p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Duration & Tags
                      </label>
                      <input
                        type="text"
                        value={videoTags}
                        onChange={(e) => setVideoTags(e.target.value)}
                        placeholder="Python, Lists, Big-O"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Video Metadata Description
                    </label>
                    <input
                      type="text"
                      value={videoDesc}
                      onChange={(e) => setVideoDesc(e.target.value)}
                      placeholder="Key concepts covered in this video..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (!chunkDocId && materials[0]) setChunkDocId(materials[0].id);
                        setChunkModalOpen(true);
                      }}
                      className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Select PDF Chunks ({selectedChunks.length} attached)</span>
                    </button>

                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={() => setActivePlForItem(null)}
                        className="px-3 py-2 text-xs font-semibold text-slate-500 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Save Lesson Module
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Nested Lesson Items */}
              <div className="space-y-2.5 pl-2 sm:pl-4 border-l-2 border-indigo-200 dark:border-indigo-900">
                {plItems.map((item) => {
                  const itemId = item.id || item._id;
                  const mappedChunks = (store.itemChunks || []).filter(
                    (c) => c.playlist_item_id === itemId
                  );
                  const mcqCount = item.cached_mcqs?.length || 0;
                  const isGen = generatingItemId === itemId;

                  return (
                    <div
                      key={itemId}
                      className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center space-x-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                            {item.code}
                          </span>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="flex items-center space-x-1">
                            <Video className="w-3 h-3" />
                            <span>{item.video_metadata?.duration || '10:00'}</span>
                          </span>
                          <span className="flex items-center space-x-1">
                            <FileText className="w-3 h-3" />
                            <span>
                              {mappedChunks.length} PDF chunk(s)
                              {mappedChunks.length > 0
                                ? ` (${mappedChunks.map((c) => c.pageRef).join(', ')})`
                                : ''}
                            </span>
                          </span>
                          <span>•</span>
                          <span>{mcqCount} Topic MCQs Cached</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {editingVideoItemId === itemId ? (
                          <div className="flex items-center space-x-1.5">
                            <input
                              type="text"
                              value={editingVideoUrl}
                              onChange={(e) => setEditingVideoUrl(e.target.value)}
                              placeholder="https://drive.google.com/file/d/.../view"
                              className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs w-52"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await updatePlaylistItemVideo({
                                  itemId,
                                  videoUrl: editingVideoUrl,
                                  userRole,
                                });
                                setEditingVideoItemId(null);
                                refreshStore();
                                showToast('Updated lesson video URL.');
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingVideoItemId(null)}
                              className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingVideoItemId(itemId);
                              setEditingVideoUrl(item.video_url || '');
                            }}
                            className="inline-flex items-center space-x-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>{item.video_url ? 'Edit Video' : 'Attach Video'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isGen}
                          onClick={() => handleGenerateMcqs(itemId, mcqCount > 0)}
                          className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer disabled:opacity-60"
                        >
                          {isGen ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : mcqCount > 0 ? (
                            <RefreshCw className="w-3.5 h-3.5" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>{mcqCount > 0 ? 'Regenerate MCQs' : 'Generate MCQs'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Chunk Selector Modal */}
      {chunkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                Attach PDF Chunks to Lesson {itemCode}
              </h3>
              <button
                type="button"
                onClick={() => setChunkModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Select Uploaded PDF Textbook
              </label>
              <select
                value={chunkDocId}
                onChange={(e) => setChunkDocId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                {materials.map((m) => (
                  <option key={m.id || m._id} value={m.id || m._id}>
                    {m.title} ({m.pageCount || 10} pages)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {loadingChunks ? (
                <p className="text-xs text-slate-500 py-6 text-center">Loading PDF chunks...</p>
              ) : availableChunks.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  No chunks found for this PDF. Upload a PDF above first.
                </p>
              ) : (
                availableChunks.map((ch) => {
                  const cid = ch._id || ch.chunk_id;
                  const checked = selectedChunks.some((s) => (s.chunk_id || s._id) === cid);
                  return (
                    <label
                      key={cid}
                      className={`block p-3.5 rounded-2xl border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-400'
                          : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start space-x-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleChunkSelection(ch)}
                          className="mt-1 rounded accent-indigo-600"
                        />
                        <div className="space-y-1 text-xs">
                          <span className="font-bold text-indigo-700 dark:text-indigo-300">
                            Chunk {(ch.chunk_index ?? 0) + 1} • {ch.pageRef || `Page ${ch.page_number}`}
                          </span>
                          <p className="whitespace-pre-wrap break-words text-slate-600 dark:text-slate-400 line-clamp-3">
                            {ch.preview || ch.text}
                          </p>
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setChunkModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
              >
                Done ({selectedChunks.length} selected)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

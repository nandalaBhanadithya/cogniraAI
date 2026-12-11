export const documentCourseId = (row) => String(row?.courseId || row?.course_id || row?.playlistId || row?.playlist_id || '').trim();

export function normalizeDocumentChunk(chunk, index, scope = {}) {
  const legacyPages = String(chunk.pageRef || '').match(/\d+/g) || [];
  const pageNumber = Number(chunk.pageNumber || chunk.page_number || chunk.pageStart || chunk.startPage || legacyPages[0] || 1);
  const pageStart = Number(chunk.pageStart || chunk.startPage || pageNumber);
  const pageEnd = Number(chunk.pageEnd || chunk.endPage || legacyPages[1] || pageStart);
  const chunkIndex = Number(chunk.chunkIndex ?? chunk.chunk_index ?? index);
  return {
    ...chunk, ...scope,
    pageNumber, page_number: pageNumber, pageStart, pageEnd, startPage: pageStart, endPage: pageEnd,
    chunkIndex, chunk_index: chunkIndex,
    pageRef: pageStart === pageEnd ? 'Page ' + pageStart : 'Pages ' + pageStart + ' - ' + pageEnd,
    heading: chunk.heading || '',
    text: String(chunk.text || chunk.preview || ''),
  };
}

export function lessonChunkRows(chunks, lesson) {
  const lessonId = lesson.id || lesson._id;
  return chunks.map((chunk, index) => {
    const id = lessonId + '_chk_' + index;
    return normalizeDocumentChunk(chunk, index, {
      id, _id: id, courseId: documentCourseId(lesson), moduleId: lesson.moduleId || lesson.module_id || null,
      lectureId: lessonId, playlist_item_id: lessonId,
      document_id: chunk.document_id || chunk.documentId || lesson.primary_document?.id || lesson.attached_pdf_id,
      chunk_id: chunk.chunk_id || chunk._id || chunk.id,
      preview: String(chunk.preview || chunk.text || '').slice(0, 400),
    });
  });
}

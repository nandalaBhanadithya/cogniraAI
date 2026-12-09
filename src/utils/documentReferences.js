export const documentIds = (record) => [record?.id, record?._id, record?.docId, record?.documentId, record?.document_id]
  .map((id) => String(id ?? '').trim()).filter(Boolean);

export function expandDocumentIds(ids, records) {
  const aliases = records.map(documentIds);
  let count;
  do {
    count = ids.size;
    for (const group of aliases) if (group.some((id) => ids.has(id))) for (const id of group) ids.add(id);
  } while (count !== ids.size);
  return ids;
}

export function lessonDocumentRecords(item) {
  return [item.primary_document, item.primaryDocument,
    ...(Array.isArray(item.attachedPdfs) ? item.attachedPdfs : []),
    ...(Array.isArray(item.assets) ? item.assets.filter((asset) => asset?.type !== 'video') : [])];
}

export function stripDocumentReferences(store, deletedIds) {
  const matches = (record) => documentIds(record).some((id) => deletedIds.has(id));
  const removedChunks = new Set();
  const itemChunks = (store.itemChunks || []).filter((chunk) => {
    if (!deletedIds.has(String(chunk.document_id ?? chunk.documentId ?? '').trim())) return true;
    removedChunks.add(String(chunk.playlist_item_id ?? chunk.playlistItemId ?? ''));
    return false;
  });
  return {
    ...store,
    items: (store.items || []).map((item) => {
      const primary = item.primary_document || item.primaryDocument;
      const clearAttachment = deletedIds.has(String(item.attached_pdf_id ?? '').trim());
      const clearPrimary = matches(item.primary_document) || matches(item.primaryDocument) ||
        (clearAttachment && primary && !documentIds(primary).length);
      const removed = clearPrimary || clearAttachment ||
        (Array.isArray(item.attachedPdfs) && item.attachedPdfs.some(matches)) ||
        (Array.isArray(item.assets) && item.assets.some((asset) => asset?.type !== 'video' && matches(asset))) ||
        removedChunks.has(String(item.id ?? item._id ?? ''));
      return {
        ...item,
        ...(removed ? { document_removed: true } : {}),
        ...(clearPrimary ? { primary_document: null, primaryDocument: null } : {}),
        ...(clearAttachment ? { attached_pdf_id: '', attached_pdf_title: '' } : {}),
        ...(Array.isArray(item.attachedPdfs) ? { attachedPdfs: item.attachedPdfs.filter((pdf) => !matches(pdf)) } : {}),
        ...(Array.isArray(item.assets) ? { assets: item.assets.filter((asset) => asset?.type === 'video' || !matches(asset)) } : {}),
      };
    }),
    itemChunks,
  };
}

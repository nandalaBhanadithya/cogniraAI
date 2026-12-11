import { useState } from 'react';
import { normalizeDocumentChunk } from '../../utils/documentChunks';

export default function DocumentChunkInspector({ chunks }) {
  const [selected, setSelected] = useState(0);
  const ordered = chunks.map((chunk, index) => normalizeDocumentChunk(chunk, index))
    .sort((a, b) => a.chunkIndex - b.chunkIndex);
  if (!ordered.length) return <p className="text-sm">No text sections were indexed.</p>;
  const index = Math.min(selected, ordered.length - 1);
  const chunk = ordered[index];
  return <section aria-label="Indexed text for MCQs" className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" className="rounded-lg border px-2 py-1 disabled:opacity-40" disabled={!index} onClick={() => setSelected(index - 1)}>Previous</button>
      <button type="button" className="rounded-lg border px-2 py-1 disabled:opacity-40" disabled={index + 1 === ordered.length} onClick={() => setSelected(index + 1)}>Next</button>
      <label className="flex min-w-0 items-center gap-2">Jump to section
        <select className="min-w-0 max-w-48 rounded border bg-white dark:bg-slate-900" value={index} onChange={(event) => setSelected(Number(event.target.value))}>
          {ordered.map((entry, position) => <option key={position} value={position}>
            {entry.pageRef}{entry.heading && entry.heading !== entry.pageRef ? ' / ' + entry.heading : ''} ({position + 1})
          </option>)}
        </select>
      </label>
    </div>
    <p aria-live="polite" className="text-xs text-slate-600 dark:text-slate-300">{chunk.pageRef} / Section {index + 1} of {ordered.length}</p>
    {chunk.heading && <h3 className="font-bold">{chunk.heading}</h3>}
    <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4 font-mono text-sm leading-relaxed dark:bg-slate-950" style={{ tabSize: 4 }}>
      {chunk.text}
    </pre>
  </section>;
}

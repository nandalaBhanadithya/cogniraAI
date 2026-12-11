import { useEffect, useRef, useState } from 'react';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export default function SinglePagePdf({ url, pageNumber, zoom, title, onPageCount }) {
  const canvasRef = useRef(null);
  const [pdf, setPdf] = useState(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let active = true;
    let loadingTask;
    setPdf(null);
    setStatus('loading');
    async function load() {
      try {
        const pdfjs = await import('pdfjs-dist');
        if (!active) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        loadingTask = pdfjs.getDocument({ url });
        const document = await loadingTask.promise;
        if (!active) return;
        onPageCount(document.numPages);
        setPdf(document);
      } catch {
        if (active) setStatus('error');
      }
    }
    void load();
    return () => {
      active = false;
      if (loadingTask) void loadingTask.destroy().catch(() => {});
    };
  }, [url, onPageCount]);

  useEffect(() => {
    if (!pdf) return undefined;
    let active = true;
    let renderTask;
    setStatus('loading');
    async function render() {
      try {
        const page = await pdf.getPage(Math.min(pageNumber, pdf.numPages));
        if (!active) return;
        const canvas = canvasRef.current;
        const viewport = page.getViewport({ scale: zoom / 100 });
        const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.ceil(viewport.width * pixelRatio);
        canvas.height = Math.ceil(viewport.height * pixelRatio);
        canvas.style.width = viewport.width + 'px';
        renderTask = page.render({ canvas, viewport, transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] });
        await renderTask.promise;
        if (active) setStatus('ready');
      } catch {
        if (active) setStatus('error');
      }
    }
    void render();
    return () => {
      active = false;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, zoom]);

  return (
    <div data-testid="pdf-binary-viewer" className="min-h-48 overflow-auto rounded-2xl border border-slate-200 bg-slate-100 p-2 dark:border-slate-800 dark:bg-slate-950 sm:p-4">
      {status !== 'ready' && <p role="status" className="p-3 text-sm">
        {status === 'error' ? 'This PDF page could not be rendered.' : 'Loading PDF page…'}
      </p>}
      <canvas ref={canvasRef} hidden={status !== 'ready'} role="img" aria-label={title + ', page ' + pageNumber}
        className="mx-auto h-auto max-w-full bg-white shadow-sm" />
    </div>
  );
}

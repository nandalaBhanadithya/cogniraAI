import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Bell, CheckCircle2, Megaphone, Search, X } from 'lucide-react';
import {
  BROADCASTS_CHANGED,
  dismissBroadcastBanner,
  hydrateBroadcastsFromCloud,
  listBroadcastHistory,
} from '../services/governanceService';

function formatStamp(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return String(iso);
  }
}

export default function BroadcastMessagesPanel({ userId = '' }) {
  const reducedMotion = useReducedMotion();
  const [filter, setFilter] = useState('all'); // 'all' | 'active' | 'dismissed'
  const [search, setSearch] = useState('');
  const [items, setItems] = useState(() => listBroadcastHistory(userId));

  useEffect(() => {
    const sync = () => setItems(listBroadcastHistory(userId));
    sync();
    void hydrateBroadcastsFromCloud(userId).then(sync).catch(() => {});
    window.addEventListener(BROADCASTS_CHANGED, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(BROADCASTS_CHANGED, sync);
      window.removeEventListener('storage', sync);
    };
  }, [userId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((b) => {
      if (filter === 'active' && b.status !== 'active') return false;
      if (filter === 'dismissed' && b.status === 'active') return false;
      if (q && !`${b.message} ${b.updatedBy || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, search]);

  return (
    <section
      aria-label="Announcements"
      data-testid="broadcast-messages-panel"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Announcements
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Platform announcements and archived notices preserved across sessions.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${items.length})` },
            { id: 'active', label: `Active (${items.filter((i) => i.status === 'active').length})` },
            {
              id: 'dismissed',
              label: `Dismissed / Past (${items.filter((i) => i.status !== 'active').length})`,
            },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              aria-pressed={filter === pill.id}
              onClick={() => setFilter(pill.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                filter === pill.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search broadcast messages"
          placeholder="Search announcements..."
          className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
          <Bell className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
            No broadcast messages found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Platform announcements and dismissed banners will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item, idx) => {
            const toneBadge =
              item.tone === 'warning'
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                : item.tone === 'success'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30';
            const statusBadge =
              item.status === 'active'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : item.status === 'dismissed'
                ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                : 'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400';

            return (
              <motion.article
                key={item.id}
                data-testid={`broadcast-item-${item.id}`}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: reducedMotion ? 0 : 0.18,
                  delay: reducedMotion ? 0 : Math.min(idx, 5) * 0.03,
                }}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 flex flex-wrap items-start justify-between gap-3 transition-colors duration-150 hover:border-indigo-300 dark:hover:border-indigo-700"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${toneBadge}`}>
                      {item.tone || 'info'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${statusBadge}`}>
                      {item.status}
                    </span>
                    {item.updatedAt && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatStamp(item.updatedAt)}
                      </span>
                    )}
                    {item.updatedBy && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        • By {item.updatedBy}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {item.message}
                  </p>
                </div>

                {item.status === 'active' ? (
                  <button
                    type="button"
                    onClick={() => setItems(dismissBroadcastBanner(item.id, userId))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Dismiss Banner</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Saved in Archive</span>
                  </span>
                )}
              </motion.article>
            );
          })}
        </div>
      )}
    </section>
  );
}

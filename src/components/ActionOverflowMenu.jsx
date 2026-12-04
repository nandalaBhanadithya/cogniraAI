// src/components/ActionOverflowMenu.jsx
import React, { useState, useEffect, useRef, useId } from 'react';
import { MoreVertical } from 'lucide-react';
import CrushDeleteButton from './CrushDeleteButton';

const MENU_OPEN_EVENT = 'cognira-overflow-menu-opened';

export default function ActionOverflowMenu({
  ariaLabel = 'More actions',
  items = [],
  triggerClassName = '',
  alwaysVisible = false,
  menuTestId = undefined,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    const onOtherMenuOpened = (e) => {
      if (e?.detail?.menuId !== menuId) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const onMouseDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    window.addEventListener(MENU_OPEN_EVENT, onOtherMenuOpened);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener(MENU_OPEN_EVENT, onOtherMenuOpened);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [menuId]);

  const handleToggle = (e) => {
    e.stopPropagation();
    const next = !isOpen;
    if (next && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MENU_OPEN_EVENT, { detail: { menuId } }));
    }
    setIsOpen(next);
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        onClick={handleToggle}
        className={`p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-opacity cursor-pointer ${
          alwaysVisible
            ? 'opacity-100'
            : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 focus:opacity-100'
        } ${triggerClassName}`}
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {isOpen && (
        <div
          role="menu"
          data-testid={menuTestId}
          className="absolute right-0 top-full mt-1.5 w-52 z-50 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-1.5 text-xs overflow-hidden"
        >
          {items.map((item, idx) => {
            const Icon = item.icon;
            if (item.destructive) {
              return (
                <CrushDeleteButton
                  key={item.key || item.label || idx}
                  previewTitle={item.crushPreviewTitle || item.label}
                  role="menuitem"
                  onDelete={(e) => {
                    e?.stopPropagation?.();
                    setIsOpen(false);
                    item.onClick?.();
                  }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
                >
                  {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                  <span>{item.label}</span>
                </CrushDeleteButton>
              );
            }
            return (
              <button
                key={item.key || item.label || idx}
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsOpen(false);
                  item.onClick?.();
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {Icon && <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// src/components/CrushDeleteButton.jsx
import React from 'react';
import { usePaperCrushDelete } from './PaperCrushProvider';

export default function CrushDeleteButton({
  onClick,
  onDelete,
  onPrepare,
  prepareOnly = false,
  previewTitle = '',
  children,
  className = '',
  type = 'button',
  ...rest
}) {
  const { triggerCrush, prepareCrushFromTrigger } = usePaperCrushDelete();

  const handleClick = (e) => {
    const btnEl = e.currentTarget;
    if (prepareOnly) {
      const prepared = prepareCrushFromTrigger(btnEl, previewTitle);
      onPrepare?.(prepared, e);
      onClick?.(e);
      return;
    }

    triggerCrush({ targetEl: btnEl, previewTitle });
    onDelete?.(e);
    onClick?.(e);
  };

  return (
    <button
      type={type}
      onClick={handleClick}
      className={className}
      {...rest}
    >
      {children}
    </button>
  );
}

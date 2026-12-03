// src/components/__tests__/PaperCrushDelete.test.jsx
import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import { PaperCrushProvider, usePaperCrushDelete } from '../PaperCrushProvider';
import CrushDeleteButton from '../CrushDeleteButton';

describe('Universal PaperCrush Delete Animation System', () => {
  it('locates [data-crush-source], spawns z-[95] portal animation, and runs delete callback', () => {
    const onDelete = vi.fn();

    render(
      <PaperCrushProvider>
        <div data-crush-source>
          <span>Lecture Note 1</span>
          <CrushDeleteButton previewTitle="Lecture Note 1" onDelete={onDelete}>
            Delete Note
          </CrushDeleteButton>
        </div>
      </PaperCrushProvider>
    );

    const portal = screen.getByTestId('paper-crush-portal');
    expect(portal).toHaveClass('fixed', 'inset-0', 'z-[95]', 'pointer-events-none');
    expect(screen.queryAllByTestId('paper-crush-instance')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Note' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('paper-crush-instance')).toHaveLength(1);
    expect(screen.getByText('Lecture Note 1', { selector: '.animate-paper-crush *' })).toBeInTheDocument();
  });

  it('supports two-step dual-confirmation modal deletes via prepareCrushFromTrigger and commitPreparedCrush', () => {
    const onConfirmDelete = vi.fn();

    function DualConfirmHarness() {
      const { commitPreparedCrush } = usePaperCrushDelete();
      const [pending, setPending] = useState(null);

      return (
        <div>
          <div data-crush-source>
            <span>HTML5 Notes PDF</span>
            <CrushDeleteButton
              prepareOnly
              previewTitle="HTML5 Notes PDF"
              onPrepare={(prep) => setPending(prep)}
            >
              Trash
            </CrushDeleteButton>
          </div>
          {pending && (
            <button
              type="button"
              onClick={() => {
                commitPreparedCrush(pending);
                onConfirmDelete();
                setPending(null);
              }}
            >
              Confirm Delete
            </button>
          )}
        </div>
      );
    }

    render(
      <PaperCrushProvider>
        <DualConfirmHarness />
      </PaperCrushProvider>
    );

    // Step 1: clicking Trash prepares animation without spawning yet
    fireEvent.click(screen.getByRole('button', { name: 'Trash' }));
    expect(screen.queryAllByTestId('paper-crush-instance')).toHaveLength(0);

    // Step 2: clicking Confirm Delete in modal triggers the crush animation and delete callback
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    expect(onConfirmDelete).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('paper-crush-instance')).toHaveLength(1);
  });

  it('handles rapid concurrent deletes without dropping animations or callbacks', () => {
    const onDelete = vi.fn();

    render(
      <PaperCrushProvider>
        <div data-crush-source>
          <CrushDeleteButton previewTitle="Item A" onDelete={() => onDelete('A')}>
            Delete A
          </CrushDeleteButton>
        </div>
        <div data-crush-source>
          <CrushDeleteButton previewTitle="Item B" onDelete={() => onDelete('B')}>
            Delete B
          </CrushDeleteButton>
        </div>
      </PaperCrushProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete B' }));

    expect(onDelete).toHaveBeenCalledTimes(2);
    expect(onDelete).toHaveBeenCalledWith('A');
    expect(onDelete).toHaveBeenCalledWith('B');
    expect(screen.getAllByTestId('paper-crush-instance')).toHaveLength(2);
  });
});

// src/components/__tests__/FloatingNotepad.test.jsx
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import FloatingNotepad from '../FloatingNotepad';

afterEach(() => {
  cleanup();
});

describe('FloatingNotepad Origin-Anchored & Fullscreen Lifecycle', () => {
  it('does NOT render floating pencil bubble on standard dashboard view when closed', () => {
    render(
      <FloatingNotepad
        isOpen={false}
        onClose={vi.fn()}
        currentVideoTime={0}
        formatTime={(s) => `${s}s`}
        fullscreenHostEl={null}
      />
    );

    expect(screen.queryByTestId('fullscreen-notepad-bubble')).not.toBeInTheDocument();
    expect(screen.queryByTestId('floating-notepad-panel')).not.toBeInTheDocument();
  });

  it('opens anchored to originRect and minimizes back into the origin trigger without leaving a bubble', () => {
    const onClose = vi.fn();
    render(
      <FloatingNotepad
        isOpen={true}
        onClose={onClose}
        currentVideoTime={42}
        formatTime={(s) => `${s}s`}
        originId="navbar-notes"
        originRect={{ left: 900, right: 980, top: 10, bottom: 44, width: 80, height: 34 }}
        fullscreenHostEl={null}
      />
    );

    const panel = screen.getByTestId('floating-notepad-panel');
    expect(panel).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Minimize to Notes Button'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('fullscreen-notepad-bubble')).not.toBeInTheDocument();
  });

  it('renders the floating pencil bubble inside fullscreenHostEl when fullscreen video mode is active', () => {
    const hostEl = document.createElement('div');
    document.body.appendChild(hostEl);

    render(
      <FloatingNotepad
        isOpen={false}
        onClose={vi.fn()}
        currentVideoTime={120}
        formatTime={(s) => `${s}s`}
        fullscreenHostEl={hostEl}
      />
    );

    const bubble = screen.getByTestId('fullscreen-notepad-bubble');
    expect(bubble).toBeInTheDocument();
    expect(hostEl.contains(bubble)).toBe(true);

    document.body.removeChild(hostEl);
  });
});

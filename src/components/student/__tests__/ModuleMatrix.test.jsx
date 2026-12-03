// src/components/student/__tests__/ModuleMatrix.test.jsx
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import ModuleMatrix from '../ModuleMatrix';

afterEach(() => {
  cleanup();
});

const SAMPLE_MODULES = [
  {
    id: 'lec-1',
    code: '1.1',
    title: 'Intro to Python and Data Structures',
    subtitle: 'Python Track',
    passivePct: 100,
    activePct: 85,
    notesCount: 2,
    type: 'playlist',
  },
  {
    id: 'lec-2',
    code: '1.2',
    title: 'Comprehensions, Generators & Memory Efficiency',
    subtitle: 'Python Track',
    passivePct: 50,
    activePct: 45,
    notesCount: 1,
    type: 'video',
  },
  {
    id: 'pdf-1',
    code: 'PDF 1',
    title: 'AlgorithmsNotesForProfessionals',
    subtitle: '320 pages • 12 concept sections',
    passivePct: 100,
    activePct: 78,
    notesCount: 4,
    type: 'pdf',
  },
];

describe('ModuleMatrix Segmented Tabs', () => {
  it('shows only Lectures by default on initial render with accurate tab counts', () => {
    render(<ModuleMatrix modules={SAMPLE_MODULES} />);

    expect(screen.getByRole('tab', { name: /Lectures \(2\)/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tab', { name: /Reference Material \(1\)/i })).toHaveAttribute(
      'aria-selected',
      'false'
    );

    expect(screen.getByText('Intro to Python and Data Structures')).toBeInTheDocument();
    expect(
      screen.getByText('Comprehensions, Generators & Memory Efficiency')
    ).toBeInTheDocument();
    expect(screen.queryByText('AlgorithmsNotesForProfessionals')).not.toBeInTheDocument();
  });

  it('switches to Reference Material tab to show PDF items and hide video lectures', () => {
    const onLaunchModule = vi.fn();
    render(<ModuleMatrix modules={SAMPLE_MODULES} onLaunchModule={onLaunchModule} />);

    fireEvent.click(screen.getByRole('tab', { name: /Reference Material \(1\)/i }));

    expect(screen.getByText('AlgorithmsNotesForProfessionals')).toBeInTheDocument();
    expect(screen.getByText('78% Mastered')).toBeInTheDocument();
    expect(screen.getByText('Notes (4)')).toBeInTheDocument();
    expect(screen.queryByText('Intro to Python and Data Structures')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Read/i }));
    expect(onLaunchModule).toHaveBeenCalledWith(SAMPLE_MODULES[2]);
  });

  it('renders clean empty states for both tabs when modules are empty or undefined', () => {
    const { rerender } = render(<ModuleMatrix modules={undefined} />);
    expect(screen.getByText(/No video lectures assigned yet\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Reference Material \(0\)/i }));
    expect(screen.getByText(/No PDF reference materials uploaded yet\./i)).toBeInTheDocument();

    rerender(<ModuleMatrix modules={[]} />);
    expect(screen.getByText(/No PDF reference materials uploaded yet\./i)).toBeInTheDocument();
  });
});

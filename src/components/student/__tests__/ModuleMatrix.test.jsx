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

describe('Course progress summaries', () => {
  const courses = [
    { id: 'python', title: 'Python', completionPct: 42, rows: [SAMPLE_MODULES[0], SAMPLE_MODULES[2]] },
    { id: 'dsa', title: 'DSA', completionPct: 0, rows: [SAMPLE_MODULES[1]] },
  ];

  it('starts with compact summaries and expands one course at a time', () => {
    render(<ModuleMatrix courseGroups={courses} />);
    const python = screen.getByRole('button', { name: /^Python/ });
    const dsa = screen.getByRole('button', { name: /^DSA/ });
    expect(python).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Launch Lecture' })).toBeNull();
    fireEvent.click(python);
    expect(screen.getByText('85% Mastered', { exact: false })).toBeInTheDocument();
    fireEvent.click(dsa);
    expect(python).toHaveAttribute('aria-expanded', 'false');
    expect(dsa).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps references accessible inside the selected course', () => {
    const onLaunchModule = vi.fn();
    render(<ModuleMatrix courseGroups={courses} initialCourseId="python" onLaunchModule={onLaunchModule} />);
    fireEvent.click(screen.getByText('Reference materials (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Open PDF' }));
    expect(onLaunchModule).toHaveBeenCalledWith(SAMPLE_MODULES[2]);
    expect(screen.queryByText('Notes (0)')).toBeNull();
  });

  it('handles an empty enrollment list', () => {
    render(<ModuleMatrix courseGroups={[]} />);
    expect(screen.getByText(/once you enroll/i)).toBeInTheDocument();
  });
});

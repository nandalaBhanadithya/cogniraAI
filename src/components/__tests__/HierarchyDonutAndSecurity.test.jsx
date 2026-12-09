// src/components/__tests__/HierarchyDonutAndSecurity.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import {
  saveCourseMaterial,
  deleteDocumentCascade,
  getDeletedDocumentIds,
  getCachedMaterials,
} from '../../services/dbClient';
import {
  createPlaylist,
  createMainModule,
  addPlaylistItem,
  assignPlaylistToStudents,
  normalizeCourseModules,
  listTeacherPlaylists,
} from '../../services/playlistClient';
import { isSubModuleComplete } from '../../services/gatingEngine';
import TeacherStudio from '../TeacherStudio';
import PlaylistTheater from '../PlaylistTheater';
import LecturePreviewModal from '../LecturePreviewModal';
import ContinueLearningCard from '../student/ContinueLearningCard';
import StudentPlaylistView from '../StudentPlaylistView';

describe('Course-Scoped PDF Deletion, 2-Level Hierarchy, CompletionDonut & GDrive Popout Shield', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('unlinks a document by its legacy ID without removing video, MCQs, or the lesson', async () => {
    const { playlist } = await createPlaylist({ title: 'Attachment cleanup' });
    const { item } = await addPlaylistItem({
      playlistId: playlist.id,
      title: 'Retained lesson',
      videoUrl: 'https://example.test/lesson.mp4',
      primary_document: { id: 'primary-id', docId: 'legacy-doc-id', type: 'pdf', text: 'Example' },
      cached_mcqs: [{ question: 'Retain this question?' }],
    });

    await deleteDocumentCascade({ documentId: 'legacy-doc-id' });
    const retained = listTeacherPlaylists().items.find((lesson) => lesson.id === item.id);
    expect(retained.primary_document).toBeNull();
    expect(retained.video_url).toBe(item.video_url);
    expect(retained.cached_mcqs).toEqual(item.cached_mcqs);
    expect(isSubModuleComplete({ id: 'empty-lesson', document_removed: true })).toBe(true);
  });

  it('deletes an uploaded PDF from TeacherStudio and removes it from shared storage and UI', async () => {
    await saveCourseMaterial({
      documentId: 'mat-del-1',
      title: 'To Be Deleted PDF',
      courseId: 'pl_python_001',
      pageCount: 5,
      userRole: 'teacher',
    });

    expect(getCachedMaterials().some((m) => m.id === 'mat-del-1')).toBe(true);

    render(<TeacherStudio userRole="teacher" />);
    fireEvent.click(screen.getByRole('button', { name: 'Materials' }));
    fireEvent.click(screen.getByRole('button', { name: /Uploaded PDFs/i }));
    expect(screen.getByText('To Be Deleted PDF')).toBeInTheDocument();

    const card = screen.getByTestId('uploaded-pdf-card-mat-del-1');
    const trashBtn = within(card).getByTitle(/Delete PDF/i);
    fireEvent.click(trashBtn);

    // Confirm permanent deletion modal
    fireEvent.click(screen.getByRole('checkbox'));
    const confirmInput = screen.getByRole('textbox', { name: /Type .* to confirm/i });
    const confirm = screen.getByRole('button', { name: /Confirm Permanent Delete/i });
    fireEvent.change(confirmInput, { target: { value: 'wrong.pdf' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(confirmInput, { target: { value: '  TO BE DELETED PDF  ' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(screen.queryByTestId('uploaded-pdf-card-mat-del-1')).not.toBeInTheDocument();
    });
    expect(getCachedMaterials().some((m) => m.id === 'mat-del-1')).toBe(false);

    expect(getDeletedDocumentIds().has('mat-del-1')).toBe(true);
    const retry = await deleteDocumentCascade({ documentId: 'mat-del-1', userRole: 'teacher' });
    expect(retry.status).toBe('deleted');
  });

  it('supports 2-level Main Module Folder -> Sub-Lecture hierarchy in playlistClient, TeacherStudio, and PlaylistTheater', async () => {
    const { playlist } = await createPlaylist({
      title: 'Systems Design',
      description: 'Scalable architectures',
      userRole: 'teacher',
    });
    const cid = playlist.id;
    const { module: mod1 } = await createMainModule({
      playlistId: cid,
      title: 'Introduction',
      number: '1',
      userRole: 'teacher',
    });
    await addPlaylistItem({
      playlistId: cid,
      moduleId: mod1.id,
      code: '1.1',
      title: 'Load Balancing Basics',
      videoUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
      userRole: 'teacher',
    });
    await assignPlaylistToStudents({
      playlistId: cid,
      studentIds: ['usr-student-alex'],
      userRole: 'teacher',
    });

    const normalized = normalizeCourseModules(cid);
    expect(normalized.length).toBe(1);
    expect(normalized[0].title).toBe('Introduction');
    expect(normalized[0].lectures.length).toBe(1);
    expect(normalized[0].lectures[0].code).toBe('1.1');

    // Render PlaylistTheater and verify Main Module Folder -> Sub-Lecture -> Lecture Video / Read PDF / Take a Quiz
    render(
      <PlaylistTheater
        playlistId={cid}
        studentId="usr-student-alex"
        onBack={vi.fn()}
      />
    );

    expect(screen.getByText('1 Introduction')).toBeInTheDocument();
    expect(screen.getByText(/1\.1 Load Balancing Basics/i)).toBeInTheDocument();

    // Expand sub-lecture 1.1 if collapsed
    const lecBtn = screen.getByRole('button', { name: /1\.1 Load Balancing Basics/i });
    if (lecBtn.getAttribute('aria-expanded') !== 'true') {
      fireEvent.click(lecBtn);
    }

    expect(screen.getByText('Lecture Video')).toBeInTheDocument();
    expect(screen.getByText('Read PDF')).toBeInTheDocument();
    expect(screen.getByText('Take a Quiz')).toBeInTheDocument();

    // Verify Google Drive iframe toolbar crop (no corner overlay box) & sandbox
    const iframe = screen.getByTitle('Load Balancing Basics');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    expect(iframe).toHaveClass('-mt-[52px]');
    expect(screen.queryByTestId('gdrive-popout-shield')).not.toBeInTheDocument();
    expect(screen.getByTestId(`folder-completion-donut-${mod1.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`folder-completion-donut-${mod1.id}`)).toHaveTextContent('0%');
  });

  it('crops Google Drive toolbar in LecturePreviewModal and hardens direct MP4 video elements', () => {
    const { rerender } = render(
      <LecturePreviewModal
        isOpen={true}
        onClose={vi.fn()}
        courseTitle="Python"
        lecture={{
          id: 'lec-gdrive-prev',
          code: '1.1',
          title: 'GDrive Preview Lecture',
          videoUrl: 'https://drive.google.com/file/d/1XyZ1234567890AbCdEf/view',
          attachedPdfs: [],
          mcqBank: [],
        }}
      />
    );

    const iframe = screen.getByTitle('GDrive Preview Lecture');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    expect(iframe).toHaveClass('-mt-[52px]');
    expect(screen.queryByTestId('gdrive-popout-shield')).not.toBeInTheDocument();

    rerender(
      <LecturePreviewModal
        isOpen={true}
        onClose={vi.fn()}
        courseTitle="Python"
        lecture={{
          id: 'lec-mp4-prev',
          code: '1.2',
          title: 'Direct MP4 Lecture',
          videoUrl: 'https://cdn.example.com/lecture.mp4',
          attachedPdfs: [],
          mcqBank: [],
        }}
      />
    );
    const videoEl = document.querySelector('video');
    expect(videoEl).toHaveAttribute('controlslist', 'nodownload');
    expect(videoEl).toHaveAttribute('disablepictureinpicture');
  });

  it('removes CompletionDonut from ContinueLearningCard and Courses Enrolled cards', () => {
    render(
      <ContinueLearningCard
        activeVideo={{ id: 'v1', title: 'Python Basics', instructor: 'Prof' }}
        passivePct={50}
        activeMasteryPct={80}
      />
    );
    expect(screen.queryByTestId('completion-donut')).not.toBeInTheDocument();

    render(<StudentPlaylistView studentId="usr-student-alex" onLaunchCourse={vi.fn()} />);
    expect(screen.getByText('Courses Enrolled')).toBeInTheDocument();
    expect(screen.queryByTestId('completion-donut')).not.toBeInTheDocument();
  });
});

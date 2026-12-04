// src/App.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import App from './App';
import VideoUploadModal from './components/VideoUploadModal';
import PlaylistTheater from './components/PlaylistTheater';
import TeacherStudio from './components/TeacherStudio';
import StudentWorkspace from './components/StudentWorkspace';
import AdminOps from './components/AdminOps';
import * as BrandIcons from './components/BrandIcons';
import {
  resetAuthStoreForTests,
  signIn,
  touchLastActive,
  INACTIVITY_TIMEOUT_MS,
} from './services/authService';

beforeEach(() => {
  localStorage.clear();
  resetAuthStoreForTests();
  window.history.pushState({}, '', '/');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('App Root Mount & Auto-Logout Smoke Tests', () => {
  it('renders the Login screen cleanly in unauthenticated state without crashing', () => {
    render(<App />);
    expect(screen.getAllByRole('button', { name: /^Sign In$/i }).length).toBeGreaterThanOrEqual(1);
  });

  it('mounts cleanly for authenticated student, teacher, and admin roles without Error Boundary fallback', async () => {
    // 1. Student
    await signIn('alex.liu@cognira.ai', 'Student@2026!');
    window.history.pushState({}, '', '/student');
    const { unmount: unmountStudent } = render(<App />);
    await waitFor(() => {
      expect(screen.queryByText(/Unable to render/i)).not.toBeInTheDocument();
      expect(screen.getByText(/cogniraAI Learning Workspace/i)).toBeInTheDocument();
    });
    unmountStudent();
    cleanup();

    // 2. Teacher
    await signIn('aris.thorne@cognira.ai', 'Teacher@2026!');
    window.history.pushState({}, '', '/teacher');
    const { unmount: unmountTeacher } = render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Teacher Studio/i)).toBeInTheDocument();
    });
    unmountTeacher();
    cleanup();

    // 3. Admin
    await signIn('admin@cognira.ai', 'Admin@2026!');
    window.history.pushState({}, '', '/admin');
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Admin User Governance Console/i)).toBeInTheDocument();
    });
  });

  it('auto-logs out cleanly on mount when lastActiveAt exceeds 60 hours without ReferenceError', async () => {
    await signIn('alex.liu@cognira.ai', 'Student@2026!');
    window.history.pushState({}, '', '/student');
    // Simulate inactivity older than 60 hours
    touchLastActive(Date.now() - INACTIVITY_TIMEOUT_MS - 5000);

    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByText(/Session expired due to inactivity\. Please sign in again\./i)
      ).toBeInTheDocument();
    });
    expect(screen.getAllByRole('button', { name: /^Sign In$/i }).length).toBeGreaterThanOrEqual(1);
  });

  it('imports all major views cleanly without missing lucide-react exports and renders VideoUploadModal Paste Link for YouTube & Google Drive', () => {
    expect(VideoUploadModal).toBeTypeOf('function');
    expect(PlaylistTheater).toBeTypeOf('function');
    expect(TeacherStudio).toBeTypeOf('function');
    expect(StudentWorkspace).toBeTypeOf('function');
    expect(AdminOps).toBeTypeOf('function');
    expect(BrandIcons.YouTubeIcon).toBeTypeOf('function');
    expect(BrandIcons.GoogleDriveIcon).toBeTypeOf('function');
    expect(BrandIcons.LinkedInIcon).toBeTypeOf('function');
    expect(BrandIcons.GitHubIcon).toBeTypeOf('function');

    render(
      <VideoUploadModal
        isOpen={true}
        onClose={vi.fn()}
        courseId="pl_import_test"
        modules={[{ id: 'm1', number: '1', title: 'Intro', lectures: [] }]}
        initialModuleId="m1"
        initialTab="link"
      />
    );

    const linkInput = screen.getByLabelText('Video Link *');

    // YouTube URL
    fireEvent.change(linkInput, {
      target: { value: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    });
    expect(screen.getByText('YouTube')).toBeInTheDocument();

    // Google Drive URL
    fireEvent.change(linkInput, {
      target: { value: 'https://drive.google.com/file/d/1DriveTestId/view' },
    });
    expect(screen.getByText('Google Drive')).toBeInTheDocument();
  });

  it('hides global header search and guards Cmd+K/Ctrl+K for admin and co_admin while keeping it active for student and teacher', async () => {
    // 1. Admin: no global header search, Cmd+K / Ctrl+K throws no errors
    await signIn('admin@cognira.ai', 'Admin@2026!');
    window.history.pushState({}, '', '/admin');
    const { unmount: unmountAdmin } = render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Admin User Governance Console/i)).toBeInTheDocument();
    });
    expect(screen.queryByPlaceholderText('Search modules, PDFs...')).not.toBeInTheDocument();
    expect(screen.queryByText('⌘K')).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(screen.queryByPlaceholderText('Search modules, PDFs...')).not.toBeInTheDocument();
    unmountAdmin();
    cleanup();

    // 2. Student: global header search renders and filters modules/lectures
    await signIn('alex.liu@cognira.ai', 'Student@2026!');
    window.history.pushState({}, '', '/student');
    const { unmount: unmountStudent } = render(<App />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search modules, PDFs...')).toBeInTheDocument();
    });
    expect(screen.getByText('⌘K')).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText('Search modules, PDFs...');
    fireEvent.change(searchInput, { target: { value: 'Python' } });
    expect(screen.getByTestId('global-search-dropdown')).toBeInTheDocument();
    unmountStudent();
    cleanup();

    // 3. Teacher: global header search renders cleanly
    await signIn('aris.thorne@cognira.ai', 'Teacher@2026!');
    window.history.pushState({}, '', '/teacher');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Teacher Studio/i)).toBeInTheDocument();
    });
    expect(screen.getByPlaceholderText('Search modules, PDFs...')).toBeInTheDocument();
    expect(screen.getByText('⌘K')).toBeInTheDocument();
  });
});

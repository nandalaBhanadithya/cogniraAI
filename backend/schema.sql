-- Supabase PostgreSQL Schema for cogniraAI LMS
-- Use Supabase Transaction/Session Pooler connection string with ?sslmode=require

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'student',
  student_code TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_by TEXT DEFAULT 'teacher',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS modules (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_number TEXT NOT NULL DEFAULT '1',
  title TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 1,
  unlock_rule JSONB NOT NULL DEFAULT '{"type":"none"}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id TEXT REFERENCES modules(id) ON DELETE SET NULL,
  code TEXT DEFAULT '',
  title TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 1,
  video_url TEXT DEFAULT '',
  video_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  attached_notes TEXT DEFAULT '',
  attached_pdf_id TEXT DEFAULT '',
  cached_mcqs JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL DEFAULT '',
  lesson_id TEXT NOT NULL,
  watched_pct INTEGER NOT NULL DEFAULT 0,
  video_completed BOOLEAN NOT NULL DEFAULT FALSE,
  active_learning_completed BOOLEAN NOT NULL DEFAULT FALSE,
  latest_quiz_score INTEGER,
  read_pages JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pdf_documents (
  id TEXT PRIMARY KEY,
  course_id TEXT DEFAULT '',
  title TEXT NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 1,
  raw_text TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pdf_pages (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES pdf_documents(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL,
  page_text TEXT NOT NULL DEFAULT '',
  headings JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, page_number)
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  module_id TEXT DEFAULT '',
  lesson_id TEXT DEFAULT '',
  score_percent INTEGER NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS module_badges (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  score_percent INTEGER NOT NULL,
  percentile INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, course_id, module_id)
);

CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  certificate_number TEXT UNIQUE NOT NULL,
  student_name TEXT NOT NULL,
  course_name TEXT NOT NULL,
  grade TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'issued',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS enrollments (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  assigned_by TEXT DEFAULT 'teacher',
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_date TEXT DEFAULT '',
  UNIQUE (student_id, course_id)
);

-- Required composite & lookup indexes
CREATE INDEX IF NOT EXISTS idx_enrollments_student_course ON enrollments (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_lesson_progress_student_course ON lesson_progress (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_student_course ON quiz_attempts (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_module_badges_student_course ON module_badges (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_certificates_student_course ON certificates (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_pdf_pages_doc_page ON pdf_pages (document_id, page_number);

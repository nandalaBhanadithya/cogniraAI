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
  required_completion_percentage INTEGER NOT NULL DEFAULT 100 CHECK (required_completion_percentage BETWEEN 0 AND 100),
  lock_answers BOOLEAN NOT NULL DEFAULT TRUE,
  score_bands JSONB NOT NULL DEFAULT '[]'::jsonb,
  branding_config JSONB NOT NULL DEFAULT '{}'::jsonb,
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
  required_completion_percentage INTEGER NOT NULL DEFAULT 100 CHECK (required_completion_percentage BETWEEN 0 AND 100),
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
  lock_mode TEXT NOT NULL DEFAULT 'none',
  prerequisite_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_progress_percentage INTEGER NOT NULL DEFAULT 0 CHECK (required_progress_percentage BETWEEN 0 AND 100),
  progress_scope TEXT NOT NULL DEFAULT 'module',
  lock_answers BOOLEAN,
  score_bands JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL DEFAULT '',
  lesson_id TEXT NOT NULL,
  watched_pct INTEGER NOT NULL DEFAULT 0,
  watch_percentage INTEGER NOT NULL DEFAULT 0 CHECK (watch_percentage BETWEEN 0 AND 100),
  last_position_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  watched_buckets JSONB NOT NULL DEFAULT '[]'::jsonb,
  video_completed BOOLEAN NOT NULL DEFAULT FALSE,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  active_learning_completed BOOLEAN NOT NULL DEFAULT FALSE,
  latest_quiz_score INTEGER,
  score_band JSONB,
  weak_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  time_spent_seconds INTEGER NOT NULL DEFAULT 0,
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
  score_band JSONB,
  weak_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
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

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id TEXT DEFAULT '',
  title TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  submission_mode TEXT NOT NULL DEFAULT 'file_upload',
  attachment_name TEXT DEFAULT '',
  attachment_data_or_url TEXT DEFAULT '',
  due_date TEXT DEFAULT '',
  passing_score INTEGER NOT NULL DEFAULT 60 CHECK (passing_score BETWEEN 0 AND 100),
  rubric JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL DEFAULT '',
  module_id TEXT DEFAULT '',
  file_name TEXT DEFAULT '',
  file_data_or_url TEXT DEFAULT '',
  content TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('not_started', 'submitted', 'graded')),
  score INTEGER,
  feedback TEXT DEFAULT '',
  scores_by_criterion JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  graded_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL DEFAULT '',
  module_id TEXT DEFAULT '',
  lesson_id TEXT DEFAULT '',
  event_type TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_student_course ON activity_logs (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_course_created ON activity_logs (course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_assignment_subs_student_course ON assignment_submissions (student_id, course_id);

CREATE TABLE IF NOT EXISTS certificate_issuances (
  id TEXT PRIMARY KEY,
  certificate_id TEXT UNIQUE NOT NULL,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  student_name TEXT NOT NULL DEFAULT 'Student',
  course_name TEXT NOT NULL DEFAULT 'Course',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, course_id)
);

-- Required composite & lookup indexes
CREATE INDEX IF NOT EXISTS idx_enrollments_student_course ON enrollments (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_lesson_progress_student_course ON lesson_progress (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_student_course ON quiz_attempts (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_module_badges_student_course ON module_badges (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_certificates_student_course ON certificates (student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_pdf_pages_doc_page ON pdf_pages (document_id, page_number);

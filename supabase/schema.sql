-- supabase/schema.sql
-- Cogniar.AI LMS 3.0 Relational Schema (PostgreSQL / Supabase Free Tier)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Course Materials (Extracted UTF-8 text & AI-generated chapters)
CREATE TABLE IF NOT EXISTS courses_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT 'Computer Science',
  extracted_text TEXT NOT NULL,
  chapters_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. AI-Generated 5-8/10 Complexity Quizzes with Rich Question Metadata
CREATE TABLE IF NOT EXISTS quizzes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id UUID REFERENCES courses_materials(id) ON DELETE CASCADE,
  difficulty_target TEXT NOT NULL DEFAULT '5-8/10',
  questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Student Quiz Attempts & Telemetry
CREATE TABLE IF NOT EXISTS quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id TEXT NOT NULL,
  quiz_id UUID REFERENCES quizzes(id) ON DELETE CASCADE,
  answers_telemetry_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  score_pct INTEGER NOT NULL CHECK (score_pct >= 0 AND score_pct <= 100),
  ai_diagnosis_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Spaced-Repetition Flashcards Auto-Generated from Missed Concepts
CREATE TABLE IF NOT EXISTS flashcards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id TEXT NOT NULL,
  material_id UUID REFERENCES courses_materials(id) ON DELETE SET NULL,
  concept_tag TEXT NOT NULL,
  front_prompt TEXT NOT NULL,
  back_explanation TEXT NOT NULL,
  mastery_level INTEGER NOT NULL DEFAULT 1 CHECK (mastery_level >= 1 AND mastery_level <= 5),
  next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast cohort & student queries
CREATE INDEX IF NOT EXISTS idx_quizzes_material_id ON quizzes(material_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_student_id ON quiz_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_quiz_id ON quiz_attempts(quiz_id);
CREATE INDEX IF NOT EXISTS idx_flashcards_student_id ON flashcards(student_id);
CREATE INDEX IF NOT EXISTS idx_flashcards_next_review ON flashcards(next_review_at);

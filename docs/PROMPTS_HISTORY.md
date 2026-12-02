# cogniraAI — Complete Prompt History

This document contains every prompt provided during the design, build, refinement, security hardening, and deployment of **cogniraAI** in chronological order.

---

### Prompt 1
> ### Project Goal
> Scaffold and build an interactive, demo-ready web prototype for an AI-First Learning Management System (LMS) in the current workspace, then start the local dev server so I can preview it immediately.
>
> ### Architecture & Tech Stack
> - **Frontend:** React (Vite) + Tailwind CSS + Lucide React (`lucide-react`) for clean SaaS UI components.
> - **State & Mock Backend:** Keep all state reactive in clean modular stores/hooks (`src/data/mockLmsData.js`) with realistic pre-populated data so every button, filter, search, and AI recommendation works with zero latency during a live executive pitch.
> - **Folder Structure:**
>   - `src/components/Navbar.jsx` (Top bar with Role Switcher pill: **Student**, **Teacher/Lecturer**, **Admin/Ops**)
>   - `src/components/StudentWorkspace.jsx` (Video player, structured progress tracker, AI test-based video recommendations)
>   - `src/components/FloatingNotepad.jsx` (Draggable, resizable, semi-transparent glassmorphic overlay)
>   - `src/components/TeacherStudio.jsx` (Drag-and-drop lecture uploader & flexible online class scheduler)
>   - `src/components/AdminOps.jsx` (Executive KPIs, AI scheduled seminar reminders, and historical record retrieval)
>
> *(Includes Detailed Feature Specifications for Global Navigation, Student Workspace, Floating Transparent Notepad, Teacher Studio, Admin Ops, and Agent Execution Steps)*

---

### Prompt 2
> ### Objective
> Refactor `Cogniar.AI LMS 3.0` into a lightweight, zero-maintenance, fail-safe web app ready for **Netlify Free Tier** hosting (and optional static preview on GitHub Pages). Replace any heavy local Python server requirement with lightweight **Netlify Serverless Functions** (`netlify/functions/ai-gateway.mjs`) so `GEMINI_API_KEY` is never exposed in the browser, bandwidth stays minimal, and strict **AI Guardrails & Token Protection** prevent misuse.
>
> ### Part 1: Netlify Hosting & Fail-Safe Optimization (Low Bandwidth / Low Credit Burn)
> 1. **Netlify Configuration (`netlify.toml`)**
> 2. **Zero-Bloat Media Strategy**
> 3. **3-Tier Fail-Safe Execution (`src/services/aiClient.js`)** (Local Ollama -> Netlify Function -> Static Fallback)
>
> ### Part 2: Strict AI Guardrails & Token Protection (`netlify/functions/ai-gateway.mjs`)
> 1. **Domain & Intent Firewall (System Instruction Lock)**
> 2. **Input Sanitization & Payload Size Caps** (12 KB max, 3,000-char text cap, binary/image rejection, prompt-injection stripping)
> 3. **Output Token Ceiling & Structured JSON Schema** (`maxOutputTokens: 600`, `temperature: 0.3`)
> 4. **Rate Limiting & Client Session Cap** (10 req/min, 30 req/hr, 25 AI calls/day in `localStorage`)
>
> ### Part 3: Frontend Updates
> Guardrail & Quota Feedback UI + `.env.example` setup.

---

### Prompt 3
> ### Objective
> Upgrade `Cogniar.AI LMS 3.0` from simulated uploads/quizzes into a persistent, database-backed, AI-evaluated learning platform while keeping total bundle size lightweight and staying within Netlify (300 credits/mo) and Supabase (500 MB) free limits.
>
> ### Part 1: Client-Side PDF Extraction & PostgreSQL Persistence
> 1. **Browser-Side PDF Text Extraction (`pdfjs-dist`)** (12,000-char cap)
> 2. **PostgreSQL Database Layer (`src/services/dbClient.js` + `supabase/schema.sql`)** (`courses_materials`, `quizzes`, `quiz_attempts`, `flashcards`)
>
> ### Part 2: 5–8/10 Complexity MCQ Generator with Rich Question Metadata
> Update `netlify/functions/ai-gateway.mjs` (`action: "generate_pdf_quiz"`) using `gemini-3.5-flash-lite` (`maxOutputTokens: 1400`, `responseMimeType: "application/json"`) to generate 6 MCQs rated 5 to 8 out of 10 in cognitive complexity with `concept_tag`, `subtopic`, `difficulty_score`, `bloom_level`, `expected_time_sec`, `distractor_diagnosis`, and `remediation_hint`.

---

### Prompt 4
> ### Objective
> Diagnose and fix the slow initial page load and component integration bottlenecks in `Cogniar.AI LMS 3.0` caused by eager `pdfjs-dist` bundling, blocking startup network checks, and gateway payload limits.
>
> - Step 1: Run Component & Bundle Audit First
> - Step 2: Apply Mandatory Performance & Integration Fixes (Dynamic import `pdfjs-dist` only on file drop, `React.lazy()` / `Suspense` route code splitting, non-blocking hydrate-first startup with `AbortSignal.timeout(1200)`, 32 KB gateway payload limit, and `vite.config.js` `manualChunks`)
> - Step 3: Verification (`npm run build` and dev server render under 500ms)

---

### Prompt 5
> website is loading yet the screen in blank check for component integration and response errors from the components

---

### Prompt 6
> ### Objective
> Refine the UI/UX of `Cogniar.AI LMS 3.0` into a calm, distraction-free, human-centric interface. Strip away engineering jargon, excessive badges, and raw telemetry clutter from the primary views while adding four specific interactive upgrades:
> 1. Plain-sight, non-intrusive Light/Dark theme switcher.
> 2. Cheat-resistant Full-Screen Quiz Mode.
> 3. Adaptive-contrast Floating Notepad with smooth 5%–20% transparent-to-translucent transition.
> 4. Progressive disclosure (hiding advanced technical details behind clean drawers/modals).

---

### Prompt 7
> now deploy the current versioin to git hub and netlifty

---

### Prompt 8
> https://github.com/nandalaBhanadithya/cogniraAI.git
>
> and create a new site

---

### Prompt 9
> make the site public

---

### Prompt 10
> ### Objective
> Upgrade `Cogniar.AI LMS 3.0` with persistent MongoDB storage, topic-based PDF indexing, a clean 4-tab Student SPA layout, in-fullscreen quiz results, a **Fullscreen Video Theater Mode**, and a **Corner-Snapping Floating Notepad Bubble** that remains accessible even inside fullscreen video playback.
>
> - Part 1: MongoDB Atlas Serverless Persistence (`netlify/functions/db-gateway.mjs` & `src/services/dbClient.js`)
> - Part 2: Context-Aware PDF Concept & Highlight Index (No Fake Timestamps)
> - Part 3: Clean Student Single-Page Sub-Navigation (`Overview`, `Study & Videos`, `Assessments`, `Revision & Reports`)
> - Part 4: Fullscreen Video Mode + 44px 4-Corner Magnetic Bubble Dot (`FloatingNotepad.jsx`)
> - Part 5: In-Fullscreen Quiz Results & Improvement Report

---

### Prompt 11
> ### Objective
> Perform a global brand rename across the entire codebase from `Cogniar.AI` / `Cogniar` to **`cogniraAI`** (exact casing).
>
> - Update UI components, `<title>`, `ai-gateway.mjs` system instruction, MongoDB database name (`cogniraai_lms`), `localStorage` keys (`cogniraai_*`), and `package.json` `"name"` (`cogniraai-lms`).
> - Verify zero remaining `cogniar` strings and run `npm run build`.

---

### Prompt 12
> ### Objective
> Upgrade `Cogniar.AI LMS 3.0` to add:
> 1. Full PDF file persistence + extracted knowledge indexing in **MongoDB Atlas** (`pdf_vault` + `materials` collections) so PDFs are never forgotten after quiz generation and can be opened directly from Flashcards or the Student Sidebar.
> 2. **Stylus Ink & Mouse Highlighter** support inside both the **Floating Notepad** (hybrid typed + stylus canvas) and the **PDF Lecture Notes / Cheatsheets Reader**.
> 3. A **Right-Side Slide-In Study Drawer** (`StudySideDrawer.jsx`) containing two dedicated tabs: **`Saved Notes`** and **`Lecture Notes / Cheatsheets`**.
> 4. **30-4-7 Spaced-Repetition Flashcard Adaptation** that hides mastered (`"Got It"`) cards and notifies the student when review intervals mature.

---

### Prompt 13
> push the changes

---

### Prompt 14
> yes

---

### Prompt 15
> ### Objective
> 1. Remove all redundant/dummy components (`backend/`, `supabase/`, duplicate micro-drill modal, and static quiz placeholders) in `cogniraAI`.
> 2. Upgrade the PDF-to-Quiz pipeline so uploading a PDF extracts **as many unique, non-overlapping MCQs (difficulty 5–8/10) as possible across every page/section** into a persistent MongoDB `question_bank`.
> 3. Configure the **Student Test Engine** to draw **6 unique, unseen questions per test** (stratified across different PDF sections/topics so every retake refreshes wide coverage), and create an automated **Verification Test Suite** (`tests/quizEngine.test.mjs`) to validate extraction, deduplication, 6-question sampling, and cognitive evaluation.

---

### Prompt 16
> why is git and javaScript not being considered as educational content

---

### Prompt 17
> # Task: Add Multi-PDF Chunking Flexibility & Dual-Confirmation Teacher Delete to `cogniraAI`
> 1. Flexible Large-PDF & Batch Upload Pipeline (remove 12,000-char total file rejection, document-level 3,000-char topic check once per file, recursive splitter `chunk_size=9500`, `chunk_overlap=400`, per-file batch status).
> 2. Teacher-Only Access Control (RBAC) returning `403 Forbidden` for students/unauthenticated users and hiding upload/delete UI when `role !== "teacher"`.
> 3. PDF Deletion with Dual Confirmation (warning modal + secondary checkbox/exact-name verification + atomic cascading delete).

---

### Prompt 18
> # Task: Secure Gemini API with 6-Hour Auto-Cutoff, Push to GitHub, and Deploy to Netlify
> 1. 6-Hour Hard Expiration Guard on Gemini API Calls (`GEMINI_KEY_EXPIRES_AT` -> HTTP `503` when missing/invalid/expired).
> 2. Git Hygiene & GitHub Push (`.gitignore`, secret scan on `git diff --cached`, commit & push).
> 3. Netlify Environment Setup & Production Deploy.

---

### Prompt 19
> generate system Architecture for the LMS model in JEPG format 
>
> create a readme for this entire build prompt convo and tools used mention tools and technologies used
> --Features build
> focus on USB AI based Evaluator and flash Card suggester

---

### Prompt 20
> push the additional changes into github and if required update the nelify server too

---

### Prompt 21
> crearte a .md file of every prompt i have provided

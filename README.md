# cogniraAI — AI-First Learning Management System

**Live Demo:** [https://cognira-ai-lms.netlify.app](https://cognira-ai-lms.netlify.app)  
**Repository:** [https://github.com/nandalaBhanadithya/cogniraAI](https://github.com/nandalaBhanadithya/cogniraAI)

`cogniraAI` is a lightweight, zero-maintenance, AI-first Learning Management System built for **Netlify Free Tier** and **MongoDB Atlas**. It transforms uploaded PDFs and video lectures into a deduplicated Question Bank, evaluates student reasoning in a cheat-resistant Fullscreen Exam Mode, and drives long-term retention through a **4-7-30 Spaced-Repetition Flashcard Suggester** linked directly back to annotated source PDF pages.

---

## System Architecture

![cogniraAI System Architecture](docs/system-architecture.jpg)

```mermaid
flowchart LR
  subgraph Client["Client Layer (React 19 + Vite + Tailwind v4)"]
    TS["Teacher Studio\n• Multi-PDF Batch Upload (pdfjs-dist)\n• Recursive 9,500-char Chunker\n• Dual-Confirm Delete"]
    SW["Student Workspace (4 Tabs)\n• Overview & Study/Video Theater\n• Fullscreen Cheat-Resistant Exam\n• Revision & 4-7-30 Flashcards"]
    FN["Floating Notepad & StudySideDrawer\n• 5–95% Adaptive Glass & 4-Corner Bubble\n• Stylus Pressure Ink & Mouse Highlighter"]
  end

  subgraph Gateway["3-Tier AI & RBAC Serverless Gateway (Netlify Functions)"]
    T1["Tier 1: Local Ollama\n(localhost:11434, 1.2s timeout)"]
    T2["Tier 2: ai-gateway.mjs\n• 6h Key Cutoff (503)\n• Academic Guardrail & Rate Limit\n• Gemini 2.5 Flash / 3.5 Flash-Lite"]
    T3["Tier 3: Instant Static Fallback\n(Demo Fallback Mode)"]
    DOC["documents.mjs & db-gateway.mjs\n• Teacher RBAC (403 for Students)\n• draw_unique_test (6 Stratified MCQs)"]
  end

  subgraph Data["Persistence & USP Engine"]
    MDB["MongoDB Atlas (cogniraai_lms)\n• materials, pdf_vault, document_chunks\n• question_bank, attempts, flashcards\n• saved_notes, student_progress"]
    LS["localStorage Hydrate-First Cache\n(Zero-latency Frame-1 Render)"]
    USP["USP Core: AI Behavioural Evaluator\n(Solid Mastery • Conceptual Confusion • Rushed/Lucky Guess)\n→ 4-7-30 Flashcard Suggester → Source PDF Page"]
  end

  TS --> T2
  TS --> DOC
  SW --> DOC
  SW --> T2
  FN --> T1 --> T2 --> T3
  DOC --> MDB
  DOC --> LS
  SW --> USP
  USP --> MDB
```

---

## Core USP: AI-Based Behavioural Evaluator & Flashcard Suggester

### 1. AI-Based Behavioural Evaluator (`quizEngine.js` + `StudentWorkspace.jsx`)
Rather than only grading right vs. wrong, `cogniraAI` pairs **Stratified 6-Question Sampling** with **Silent Behavioural Telemetry** inside a **Cheat-Resistant Fullscreen Exam**:

- **Non-Repeating 6-Question Rotation (`draw_unique_test`):** Draws 6 unseen `5–8/10` complexity MCQs per test using a round-robin topic-spread algorithm across `question_bank` buckets (`conceptTag` / `pageRef`). Previously missed questions (`weakQuestionIds`) are prioritized if the unseen bank is exhausted.
- **Cheat-Resistant Fullscreen Exam Mode:** Launches via `requestFullscreen()` inside an edge-to-edge overlay (`fixed inset-0 z-50`), blocking clipboard shortcuts (`Ctrl/Cmd + C/V/X/F`), context menus, and monitoring `visibilitychange`, `window.blur`, and `fullscreenchange` with a **2-strike auto-submit** integrity policy.
- **4-Way Behavioural Classification (`evaluateQuizTelemetry`):**
  - **Solid Mastery:** Correct answer with deliberate reasoning time (`>= 10s` and `< 2` option switches).
  - **Lucky Guess:** Correct answer submitted too quickly (`< 10s`) or after `>= 2` option switches.
  - **Rushed Guess:** Incorrect answer submitted in `< 15s`.
  - **Conceptual Confusion:** Incorrect answer after `>= 15s`, matched against question-specific `distractorDiagnosis` misconceptions and `remediationHint`.
- **In-Fullscreen Improvement Report:** Transitions directly inside fullscreen upon submission to display score, integrity status (`Verified Clean` vs. `Flagged: Tab/Fullscreen Exit`), behavioural breakdown, and priority revision links.

### 2. 4-7-30 Spaced-Repetition Flashcard Suggester & Source PDF Bridge
- **Automatic Card Synthesis:** Every missed or confused question automatically generates a spaced-repetition flashcard containing `conceptTag`, `sourceSection`, `pageRef`, and the targeted `remediationHint`.
- **4 → 7 → 30 Day Progression (`updateFlashcardSrs`):**
  - Clicking **`Got It`** hides the card immediately from the active deck and advances its schedule: `Stage 0 (New)` → `Stage 1 (+4 days)` → `Stage 2 (+7 days)` → `Stage 3 (+30 days: Mastered)`.
  - Clicking **`Need Review`** resets the card to `Stage 0` (due immediately).
- **Due-Review Alerts & Time-Jump Demo:** Displays a **Revision Due** banner and Navbar bell badge when scheduled cards mature, plus **Simulate Time Jump (`+4d` / `+7d` / `+30d`)** controls for live verification.
- **Direct Source PDF Deep-Link:** Clicking **`View Source PDF (Page X)`** on the back of any flashcard opens the right-side `StudySideDrawer` directly on that exact PDF page inside the **Annotated PDF Reader**.

---

## All Features Built

- **Multi-PDF Batch Ingestion & Recursive Chunking (`TeacherStudio.jsx`, `pdfExtractor.js`):**
  - Browser-side `pdfjs-dist` extraction supports 100+ page textbooks (> 50,000 chars) without total-length rejection.
  - `recursiveChunkPages()` splits text (`chunkSize = 9500`, `chunkOverlap = 400`) so every chunk stays under 12,000 chars.
  - Runs an educational scope check once per file (title + first 3,000 chars), then generates deduplicated 5–8/10 MCQs (`questionHash`) across chunks into MongoDB `question_bank`.
  - Persists full PDF binaries (up to 4 MB) in MongoDB `pdf_vault` for lazy loading.
- **Teacher-Only RBAC & Dual-Confirmation Delete (`documents.mjs`, `TeacherStudio.jsx`):**
  - Upload (`POST /api/documents/upload`) and Delete (`DELETE /api/documents/{document_id}`) enforce `role === "teacher"` (returning `403 Forbidden` for students).
  - Deleting a PDF requires a 2-step confirmation modal (checkbox + exact title match) and cascades across `materials`, `document_chunks`, `pdf_vault`, `quizzes`, `question_bank`, and `flashcards`.
- **4-Tab Student Workspace & Video Theater Mode (`StudentWorkspace.jsx`):**
  - Clean sub-navigation: **Overview**, **Study & Videos**, **Assessments**, and **Revision & Reports**.
  - **Fullscreen Video Theater Mode** (`videoStageRef`) portals the Floating Notepad inside the fullscreen container so note-taking stays active over video playback.
- **Adaptive-Contrast Floating Notepad & StudySideDrawer (`FloatingNotepad.jsx`, `StudySideDrawer.jsx`):**
  - Smooth **5%–95%** opacity/blur interpolation, automatic white-on-dark / black-on-light contrast (switching to white text when overlapping `>= 30%` of the video player), and a **44px × 44px 4-corner magnetic bubble**.
  - Hybrid **Type + Stylus Ink** (`HTML5 Pointer Events` with `e.pressure` stroke scaling) and **Mouse Highlighter** with horizontal line snapping on PDF sheets.
  - **`Saved Notes`** deep-link back to the exact Video timestamp or PDF page where the note began.
- **Security & Cost Protection (`ai-gateway.mjs`):**
  - **6-Hour Hard Expiration Cutoff (`GEMINI_KEY_EXPIRES_AT`):** Returns `503 Service Unavailable` when expired or unset to prevent unexpected API billing.
  - Sliding-window IP rate limiter (10 req/min, 30 req/hr), daily client quota (`25/day`), and strict academic-scope prompt firewall (permitting STEM, Git, JavaScript, Python, SQL, and coursework while blocking off-topic/image/injection requests).

---

## Tools & Technologies Used

| Layer | Tools & Technologies |
| :--- | :--- |
| **Frontend UI** | React 19, Vite 8 (`@vitejs/plugin-react`), Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React |
| **PDF & Ink Engines** | `pdfjs-dist` (lazy-loaded client-side PDF parsing & canvas rendering), HTML5 Pointer Events Canvas API (`e.pressure`), Browser Fullscreen API |
| **AI & 3-Tier Fail-Safe** | `@google/genai` (`gemini-2.5-flash` & `gemini-3.5-flash-lite`), Local Ollama (`localhost:11434`), Static Demo Fallback |
| **Backend & Database** | Netlify Serverless Functions (`ai-gateway.mjs`, `db-gateway.mjs`, `documents.mjs`), MongoDB Atlas (`mongodb` Node driver), `localStorage` Hydrate-First Cache |
| **Testing & CI/CD** | Node.js Built-in Test Runner (`node --test`), GitHub, Netlify CLI / MCP |

---

## Local Development & Verification

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables (optional — app runs in Demo Fallback Mode without keys)
cp .env.example .env

# 3. Run automated verification suite (chunking, deduplication, 6-Q rotation, RBAC, 6h cutoff)
npm run test:quiz

# 4. Build for production
npm run build

# 5. Start local dev server
npm run dev
```

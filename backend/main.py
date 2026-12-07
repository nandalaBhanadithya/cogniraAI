"""Minimal FastAPI backend for Render + Supabase PostgreSQL + Server-Side AI."""

import hashlib
import io
import json
import os
import re
import time
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError:  # pragma: no cover
    psycopg = None
    dict_row = None

try:
    from pypdf import PdfReader
except ImportError:  # pragma: no cover
    PdfReader = None

try:
    from google import genai
except ImportError:  # pragma: no cover
    genai = None

app = FastAPI(title="cogniraAI LMS API", version="1.0.0")

# CORS for Netlify production & localhost dev
_default_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "https://cognira-ai-lms.netlify.app",
]
_extra_origins = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(dict.fromkeys(_default_origins + _extra_origins)),
    allow_origin_regex=r"^https://[a-z0-9-]+\.netlify\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Student Alias & DB Helpers ---
ALEX_ALIASES = ("student-alex-liu-2026", "usr-student-alex")


def get_student_aliases(student_id: str) -> List[str]:
    clean = (student_id or "").strip()
    if not clean or clean in ALEX_ALIASES:
        return list(ALEX_ALIASES)
    return [clean]


def canonical_student_id(student_id: str) -> str:
    clean = (student_id or "").strip()
    if not clean or clean == "usr-student-alex":
        return "student-alex-liu-2026"
    return clean


def get_db_conn():
    dsn = os.getenv("DATABASE_URL", "").strip()
    if not dsn or psycopg is None:
        return None
    if "sslmode=" not in dsn:
        sep = "&" if "?" in dsn else "?"
        dsn = f"{dsn}{sep}sslmode=require"
    return psycopg.connect(dsn, row_factory=dict_row, connect_timeout=5)


# --- Server-Side AI Cache & Quota Guard ---
_AI_CACHE: Dict[str, List[Dict[str, Any]]] = {}
_AI_DAILY_QUOTA = {"date": "", "count": 0}
MAX_DAILY_AI_CALLS = int(os.getenv("MAX_DAILY_AI_CALLS", "200"))


def _check_and_increment_ai_quota() -> bool:
    today = time.strftime("%Y-%m-%d", time.gmtime())
    if _AI_DAILY_QUOTA["date"] != today:
        _AI_DAILY_QUOTA["date"] = today
        _AI_DAILY_QUOTA["count"] = 0
    if _AI_DAILY_QUOTA["count"] >= MAX_DAILY_AI_CALLS:
        return False
    _AI_DAILY_QUOTA["count"] += 1
    return True


def _build_local_fallback_mcqs(text: str, topic: str, count: int = 5) -> List[Dict[str, Any]]:
    sentences = [
        s.strip()
        for s in re.split(r"(?<=[.!?])\s+|\n+", text.strip())
        if len(s.strip()) >= 25
    ]
    pool = sentences[: max(1, count)] if sentences else [topic]
    mcqs = []
    for idx, sent in enumerate(pool[:count]):
        words = sorted(
            {w for w in re.findall(r"[A-Za-z][A-Za-z0-9_-]{4,}", sent)},
            key=len,
            reverse=True,
        )
        answer = words[0] if words else "Core Concept"
        distractors = [w for w in words[1:4]]
        while len(distractors) < 3:
            distractors.append(f"Alternative {len(distractors) + 1}")
        options = distractors[:3]
        correct_idx = idx % 4
        options.insert(correct_idx, answer)
        stem = (
            sent.replace(answer, "______", 1)
            if answer in sent
            else f"Which term best completes this concept from {topic}: {sent[:110]}?"
        )
        mcqs.append(
            {
                "id": f"mcq-fb-{idx + 1}",
                "question": stem,
                "options": options[:4],
                "correctIndex": correct_idx,
                "conceptTag": topic or "Course Material",
                "explanation": f"Derived from source: {sent[:160]}",
            }
        )
    return mcqs


# --- Routes ---
@app.get("/api/health")
def health():
    has_db = bool(os.getenv("DATABASE_URL", "").strip())
    has_ai = bool(
        os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("AI_API_KEY", "").strip()
    )
    return {
        "ok": True,
        "service": "cogniraai-render-api",
        "dbConfigured": has_db,
        "aiConfigured": has_ai,
    }


@app.get("/api/playlists")
def get_playlists(student_id: Optional[str] = Query(default=None)):
    conn = get_db_conn()
    if conn is None:
        return {"configured": False, "fallback": True}

    with conn:
        with conn.cursor() as cur:
            if student_id:
                aliases = get_student_aliases(student_id)
                cur.execute(
                    """
                    SELECT DISTINCT c.* FROM courses c
                    JOIN enrollments e ON e.course_id = c.id
                    WHERE e.student_id = ANY(%s)
                    ORDER BY c.created_at DESC
                    """,
                    (aliases,),
                )
                courses = cur.fetchall()
                cur.execute(
                    "SELECT * FROM enrollments WHERE student_id = ANY(%s)",
                    (aliases,),
                )
                raw_enrollments = cur.fetchall()
            else:
                cur.execute("SELECT * FROM courses ORDER BY created_at DESC")
                courses = cur.fetchall()
                cur.execute("SELECT * FROM enrollments")
                raw_enrollments = cur.fetchall()

            course_ids = [c["id"] for c in courses]
            raw_modules, raw_lessons = [], []
            if course_ids:
                cur.execute(
                    "SELECT * FROM modules WHERE course_id = ANY(%s) ORDER BY order_index ASC",
                    (course_ids,),
                )
                raw_modules = cur.fetchall()
                cur.execute(
                    "SELECT * FROM lessons WHERE course_id = ANY(%s) ORDER BY order_index ASC",
                    (course_ids,),
                )
                raw_lessons = cur.fetchall()

    modules = [
        {
            **m,
            "playlistId": m["course_id"],
            "number": m["module_number"],
            "orderIndex": m["order_index"],
            "unlockRule": m["unlock_rule"],
        }
        for m in raw_modules
    ]
    lessons = [
        {
            **l,
            "playlist_id": l["course_id"],
            "moduleId": l["module_id"],
        }
        for l in raw_lessons
    ]
    assignments = [
        {
            "id": e["id"],
            "playlist_id": e["course_id"],
            "courseId": e["course_id"],
            "student_id": e["student_id"],
            "studentId": e["student_id"],
            "assigned_by": e["assigned_by"],
            "assigned_at": e["assigned_at"],
            "dueDate": e["due_date"],
        }
        for e in raw_enrollments
    ]

    return {
        "configured": True,
        "playlists": courses,
        "modules": modules,
        "items": lessons,
        "assignments": assignments,
    }


class PlaylistSyncPayload(BaseModel):
    playlists: List[Dict[str, Any]] = []
    modules: List[Dict[str, Any]] = []
    items: List[Dict[str, Any]] = []
    assignments: List[Dict[str, Any]] = []


@app.post("/api/playlists/sync")
def sync_playlists(payload: PlaylistSyncPayload):
    conn = get_db_conn()
    if conn is None:
        return {"configured": False, "fallback": True}

    with conn:
        with conn.cursor() as cur:
            for c in payload.playlists:
                cid = str(c.get("id") or c.get("_id") or "")
                if not cid:
                    continue
                cur.execute(
                    """
                    INSERT INTO courses (id, title, description, created_by, updated_at)
                    VALUES (%s, %s, %s, %s, NOW())
                    ON CONFLICT (id) DO UPDATE SET
                      title = EXCLUDED.title,
                      description = EXCLUDED.description,
                      updated_at = NOW()
                    """,
                    (cid, c.get("title", "Course"), c.get("description", ""), c.get("created_by", "teacher")),
                )
            for m in payload.modules:
                mid = str(m.get("id") or m.get("_id") or "")
                cid = str(m.get("playlistId") or m.get("playlist_id") or m.get("courseId") or "")
                if not mid or not cid:
                    continue
                cur.execute(
                    """
                    INSERT INTO modules (id, course_id, module_number, title, order_index, unlock_rule, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s::jsonb, NOW())
                    ON CONFLICT (id) DO UPDATE SET
                      module_number = EXCLUDED.module_number,
                      title = EXCLUDED.title,
                      order_index = EXCLUDED.order_index,
                      unlock_rule = EXCLUDED.unlock_rule,
                      updated_at = NOW()
                    """,
                    (
                        mid,
                        cid,
                        str(m.get("number", "1")),
                        m.get("title", "Module"),
                        int(m.get("orderIndex", 1)),
                        json.dumps(m.get("unlockRule") or {"type": "none"}),
                    ),
                )
            for it in payload.items:
                iid = str(it.get("id") or it.get("_id") or "")
                cid = str(it.get("playlist_id") or it.get("playlistId") or it.get("courseId") or "")
                if not iid or not cid:
                    continue
                cur.execute(
                    """
                    INSERT INTO lessons (id, course_id, module_id, code, title, order_index, video_url, video_metadata, attached_notes, attached_pdf_id, cached_mcqs, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s::jsonb, NOW())
                    ON CONFLICT (id) DO UPDATE SET
                      module_id = EXCLUDED.module_id,
                      code = EXCLUDED.code,
                      title = EXCLUDED.title,
                      order_index = EXCLUDED.order_index,
                      video_url = EXCLUDED.video_url,
                      video_metadata = EXCLUDED.video_metadata,
                      attached_notes = EXCLUDED.attached_notes,
                      attached_pdf_id = EXCLUDED.attached_pdf_id,
                      cached_mcqs = EXCLUDED.cached_mcqs,
                      updated_at = NOW()
                    """,
                    (
                        iid,
                        cid,
                        it.get("moduleId") or it.get("module_id"),
                        it.get("code", ""),
                        it.get("title", "Lesson"),
                        int(it.get("order_index", 1)),
                        it.get("video_url") or it.get("videoUrl") or "",
                        json.dumps(it.get("video_metadata") or {}),
                        it.get("attached_notes") or it.get("lectureNotes") or "",
                        it.get("attached_pdf_id") or "",
                        json.dumps(it.get("cached_mcqs") or it.get("mcqBank") or []),
                    ),
                )
            for a in payload.assignments:
                cid = str(a.get("playlist_id") or a.get("playlistId") or a.get("courseId") or "")
                sid = canonical_student_id(str(a.get("student_id") or a.get("studentId") or ""))
                if not cid or not sid:
                    continue
                cur.execute(
                    """
                    INSERT INTO enrollments (id, student_id, course_id, assigned_by, due_date)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (student_id, course_id) DO UPDATE SET
                      assigned_by = EXCLUDED.assigned_by,
                      due_date = EXCLUDED.due_date
                    """,
                    (
                        f"{cid}_{sid}",
                        sid,
                        cid,
                        a.get("assigned_by") or a.get("assignedBy") or "teacher",
                        a.get("dueDate") or a.get("due_date") or "",
                    ),
                )

    return {"configured": True, "ok": True}


@app.get("/api/progress")
def get_progress(student_id: str = Query(default="student-alex-liu-2026")):
    conn = get_db_conn()
    if conn is None:
        return {"configured": False, "fallback": True}

    aliases = get_student_aliases(student_id)
    with conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM lesson_progress WHERE student_id = ANY(%s)",
                (aliases,),
            )
            rows = cur.fetchall()
    progress = [{**r, "playlist_item_id": r["lesson_id"]} for r in rows]
    return {"configured": True, "progress": progress}


class ProgressUpsertPayload(BaseModel):
    student_id: str = "student-alex-liu-2026"
    course_id: str = ""
    lesson_id: str
    watched_pct: int = 0
    video_completed: bool = False
    active_learning_completed: bool = False
    latest_quiz_score: Optional[int] = None
    read_pages: List[int] = []


@app.post("/api/progress")
def upsert_progress(payload: ProgressUpsertPayload):
    conn = get_db_conn()
    if conn is None:
        return {"configured": False, "fallback": True}

    sid = canonical_student_id(payload.student_id)
    row_id = f"{sid}_{payload.lesson_id}"
    with conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO lesson_progress (id, student_id, course_id, lesson_id, watched_pct, video_completed, active_learning_completed, latest_quiz_score, read_pages, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, NOW())
                ON CONFLICT (id) DO UPDATE SET
                  watched_pct = GREATEST(lesson_progress.watched_pct, EXCLUDED.watched_pct),
                  video_completed = lesson_progress.video_completed OR EXCLUDED.video_completed,
                  active_learning_completed = lesson_progress.active_learning_completed OR EXCLUDED.active_learning_completed,
                  latest_quiz_score = COALESCE(EXCLUDED.latest_quiz_score, lesson_progress.latest_quiz_score),
                  read_pages = EXCLUDED.read_pages,
                  updated_at = NOW()
                RETURNING *
                """,
                (
                    row_id,
                    sid,
                    payload.course_id,
                    payload.lesson_id,
                    max(0, min(100, payload.watched_pct)),
                    payload.video_completed,
                    payload.active_learning_completed,
                    payload.latest_quiz_score,
                    json.dumps(sorted(set(payload.read_pages))),
                ),
            )
            saved = cur.fetchone()
    return {"configured": True, "ok": True, "progress": saved}


@app.post("/api/pdf/extract")
async def extract_pdf(
    file: UploadFile = File(...),
    document_id: str = Form(default=""),
    course_id: str = Form(default=""),
):
    if PdfReader is None:
        raise HTTPException(status_code=500, detail="pypdf is not installed on server.")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty PDF upload.")

    reader = PdfReader(io.BytesIO(raw_bytes))
    pages: List[Dict[str, Any]] = []
    full_parts: List[str] = []

    # Extract every page 1..N without truncation or placeholder text
    for idx, page in enumerate(reader.pages, start=1):
        extracted = (page.extract_text() or "").replace("\r\n", "\n").replace("\r", "\n").strip()
        pages.append({"pageNumber": idx, "text": extracted})
        if extracted:
            full_parts.append(f"[Page {idx}]\n{extracted}")

    raw_text = "\n\n".join(full_parts)
    doc_id = document_id.strip() or f"pdf-{hashlib.sha1(raw_bytes).hexdigest()[:12]}"

    conn = get_db_conn()
    if conn is not None:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO pdf_documents (id, course_id, title, page_count, raw_text, updated_at)
                    VALUES (%s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (id) DO UPDATE SET
                      page_count = EXCLUDED.page_count,
                      raw_text = EXCLUDED.raw_text,
                      updated_at = NOW()
                    """,
                    (doc_id, course_id, file.filename or "Document.pdf", len(pages), raw_text),
                )
                for p in pages:
                    cur.execute(
                        """
                        INSERT INTO pdf_pages (id, document_id, page_number, page_text)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT (document_id, page_number) DO UPDATE SET
                          page_text = EXCLUDED.page_text
                        """,
                        (f"{doc_id}_p{p['pageNumber']}", doc_id, p["pageNumber"], p["text"]),
                    )

    return {
        "ok": True,
        "documentId": doc_id,
        "pageCount": len(pages),
        "pages": pages,
        "rawText": raw_text,
    }


class McqGenerateRequest(BaseModel):
    text: str
    topic: str = "Course Concepts"
    count: int = 5


@app.post("/api/ai/generate-mcqs")
def generate_mcqs(payload: McqGenerateRequest):
    clean_text = (payload.text or "").strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Source text is required.")

    count = max(1, min(12, payload.count))
    cache_key = hashlib.sha256(f"{payload.topic}:{count}:{clean_text[:4000]}".encode()).hexdigest()
    if cache_key in _AI_CACHE:
        return {"ok": True, "cached": True, "mcqs": _AI_CACHE[cache_key]}

    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("AI_API_KEY") or "").strip()
    if not api_key or genai is None or not _check_and_increment_ai_quota():
        fallback = _build_local_fallback_mcqs(clean_text, payload.topic, count)
        _AI_CACHE[cache_key] = fallback
        return {"ok": True, "tier": "fallback", "mcqs": fallback}

    try:
        client = genai.Client(api_key=api_key)
        prompt = (
            f"Generate {count} multiple-choice questions strictly grounded in the text below "
            f"for topic '{payload.topic}'. Return ONLY a JSON array where each item has: "
            f"question (string), options (array of 4 strings), correctIndex (0-3), "
            f"conceptTag (string), explanation (string).\n\nText:\n{clean_text[:8000]}"
        )
        resp = client.models.generate_content(
            model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
            contents=prompt,
        )
        raw = (resp.text or "").strip()
        match = re.search(r"\[[\s\S]*\]", raw)
        parsed = json.loads(match.group(0) if match else raw)
        if isinstance(parsed, list) and parsed:
            _AI_CACHE[cache_key] = parsed[:count]
            return {"ok": True, "tier": "cloud", "mcqs": parsed[:count]}
    except Exception:
        pass

    fallback = _build_local_fallback_mcqs(clean_text, payload.topic, count)
    _AI_CACHE[cache_key] = fallback
    return {"ok": True, "tier": "fallback", "mcqs": fallback}

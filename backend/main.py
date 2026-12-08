"""Minimal FastAPI backend for Render + Supabase PostgreSQL + Server-Side AI."""

import hashlib
import io
import json
import math
import os
import re
import time
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, Response, UploadFile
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

    courses_out = [
        {
            **c,
            "requiredCompletionPercentage": c.get("required_completion_percentage", 100),
        }
        for c in courses
    ]
    modules = [
        {
            **m,
            "playlistId": m["course_id"],
            "number": m["module_number"],
            "orderIndex": m["order_index"],
            "unlockRule": m["unlock_rule"],
            "requiredCompletionPercentage": m.get("required_completion_percentage", 100),
        }
        for m in raw_modules
    ]
    lessons = [
        {
            **l,
            "playlist_id": l["course_id"],
            "moduleId": l["module_id"],
            "lockMode": l.get("lock_mode", "none"),
            "prerequisiteIds": l.get("prerequisite_ids") or [],
            "requiredProgressPercentage": l.get("required_progress_percentage", 0),
            "progressScope": l.get("progress_scope", "module"),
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
        "playlists": courses_out,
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
                req_pct = max(0, min(100, int(c.get("required_completion_percentage", c.get("requiredCompletionPercentage", 100)))))
                cur.execute(
                    """
                    INSERT INTO courses (id, title, description, created_by, required_completion_percentage, updated_at)
                    VALUES (%s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (id) DO UPDATE SET
                      title = EXCLUDED.title,
                      description = EXCLUDED.description,
                      required_completion_percentage = EXCLUDED.required_completion_percentage,
                      updated_at = NOW()
                    """,
                    (cid, c.get("title", "Course"), c.get("description", ""), c.get("created_by", "teacher"), req_pct),
                )
            for m in payload.modules:
                mid = str(m.get("id") or m.get("_id") or "")
                cid = str(m.get("playlistId") or m.get("playlist_id") or m.get("courseId") or "")
                if not mid or not cid:
                    continue
                mod_req_pct = max(0, min(100, int(m.get("required_completion_percentage", m.get("requiredCompletionPercentage", 100)))))
                cur.execute(
                    """
                    INSERT INTO modules (id, course_id, module_number, title, order_index, unlock_rule, required_completion_percentage, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s, NOW())
                    ON CONFLICT (id) DO UPDATE SET
                      module_number = EXCLUDED.module_number,
                      title = EXCLUDED.title,
                      order_index = EXCLUDED.order_index,
                      unlock_rule = EXCLUDED.unlock_rule,
                      required_completion_percentage = EXCLUDED.required_completion_percentage,
                      updated_at = NOW()
                    """,
                    (
                        mid,
                        cid,
                        str(m.get("number", "1")),
                        m.get("title", "Module"),
                        int(m.get("orderIndex", 1)),
                        json.dumps(m.get("unlockRule") or {"type": "none"}),
                        mod_req_pct,
                    ),
                )
            for it in payload.items:
                iid = str(it.get("id") or it.get("_id") or "")
                cid = str(it.get("playlist_id") or it.get("playlistId") or it.get("courseId") or "")
                if not iid or not cid:
                    continue
                lock_mode = str(it.get("lock_mode") or it.get("lockMode") or "none")
                prereq_ids = it.get("prerequisite_ids") if it.get("prerequisite_ids") is not None else (it.get("prerequisiteIds") or [])
                req_prog = max(0, min(100, int(it.get("required_progress_percentage", it.get("requiredProgressPercentage", 0)))))
                prog_scope = str(it.get("progress_scope") or it.get("progressScope") or "module")
                cur.execute(
                    """
                    INSERT INTO lessons (id, course_id, module_id, code, title, order_index, video_url, video_metadata, attached_notes, attached_pdf_id, cached_mcqs, lock_mode, prerequisite_ids, required_progress_percentage, progress_scope, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s::jsonb, %s, %s::jsonb, %s, %s, NOW())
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
                      lock_mode = EXCLUDED.lock_mode,
                      prerequisite_ids = EXCLUDED.prerequisite_ids,
                      required_progress_percentage = EXCLUDED.required_progress_percentage,
                      progress_scope = EXCLUDED.progress_scope,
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
                        lock_mode,
                        json.dumps(prereq_ids if isinstance(prereq_ids, list) else []),
                        req_prog,
                        prog_scope,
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
    lesson_id: str = ""
    watched_pct: int = 0
    last_position_seconds: float = 0.0
    duration_seconds: float = 0.0
    watched_buckets: List[int] = []
    video_completed: bool = False
    active_learning_completed: bool = False
    latest_quiz_score: Optional[int] = None
    read_pages: List[int] = []


def _compute_verified_watch_state(
    existing_row: Optional[Dict[str, Any]],
    incoming_buckets: List[int],
    last_pos: float,
    duration_sec: float,
) -> Dict[str, Any]:
    existing_dur = float((existing_row or {}).get("duration_seconds") or 0)
    safe_dur = max(1.0, float(duration_sec or existing_dur or 1.0))
    safe_pos = max(0.0, min(safe_dur, float(last_pos or 0.0)))
    total_buckets = max(1, math.ceil(safe_dur / 5.0))

    prev_buckets = (existing_row or {}).get("watched_buckets") or []
    valid_prev = {
        int(b) for b in prev_buckets if isinstance(b, (int, float)) and 0 <= int(b) < total_buckets
    }
    valid_in = {
        int(b) for b in (incoming_buckets or []) if isinstance(b, (int, float)) and 0 <= int(b) < total_buckets
    }
    if safe_pos > 0:
        valid_in.add(min(total_buckets - 1, int(safe_pos // 5)))

    merged_buckets = sorted(valid_prev | valid_in)
    computed_pct = min(100, round((len(merged_buckets) / total_buckets) * 100))
    prev_pct = int((existing_row or {}).get("watch_percentage") or (existing_row or {}).get("watched_pct") or 0)
    watch_pct = max(prev_pct, computed_pct)
    is_done = bool((existing_row or {}).get("is_completed") or (existing_row or {}).get("video_completed") or watch_pct >= 90)
    return {
        "last_position_seconds": safe_pos,
        "duration_seconds": safe_dur,
        "watched_buckets": merged_buckets,
        "watch_percentage": watch_pct,
        "is_completed": is_done,
    }


def _save_verified_progress(
    student_id: str,
    lesson_id: str,
    course_id: str,
    last_pos: float,
    duration_sec: float,
    watched_buckets: List[int],
    active_completed: bool = False,
    latest_quiz_score: Optional[int] = None,
    read_pages: Optional[List[int]] = None,
):
    conn = get_db_conn()
    if conn is None:
        return {"configured": False, "fallback": True}

    sid = canonical_student_id(student_id)
    row_id = f"{sid}_{lesson_id}"
    with conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM lesson_progress WHERE id = %s", (row_id,))
            existing = cur.fetchone()
            verified = _compute_verified_watch_state(existing, watched_buckets, last_pos, duration_sec)
            merged_pages = sorted(
                set((existing or {}).get("read_pages") or []) | set(read_pages or [])
            )
            cur.execute(
                """
                INSERT INTO lesson_progress (
                  id, student_id, course_id, lesson_id, watched_pct, watch_percentage,
                  last_position_seconds, duration_seconds, watched_buckets,
                  video_completed, is_completed, active_learning_completed,
                  latest_quiz_score, read_pages, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s::jsonb, NOW())
                ON CONFLICT (id) DO UPDATE SET
                  course_id = COALESCE(NULLIF(EXCLUDED.course_id, ''), lesson_progress.course_id),
                  watched_pct = GREATEST(lesson_progress.watched_pct, EXCLUDED.watch_percentage),
                  watch_percentage = GREATEST(lesson_progress.watch_percentage, EXCLUDED.watch_percentage),
                  last_position_seconds = EXCLUDED.last_position_seconds,
                  duration_seconds = GREATEST(lesson_progress.duration_seconds, EXCLUDED.duration_seconds),
                  watched_buckets = EXCLUDED.watched_buckets,
                  video_completed = lesson_progress.video_completed OR EXCLUDED.is_completed,
                  is_completed = lesson_progress.is_completed OR EXCLUDED.is_completed,
                  active_learning_completed = lesson_progress.active_learning_completed OR EXCLUDED.active_learning_completed,
                  latest_quiz_score = COALESCE(EXCLUDED.latest_quiz_score, lesson_progress.latest_quiz_score),
                  read_pages = EXCLUDED.read_pages,
                  updated_at = NOW()
                RETURNING *
                """,
                (
                    row_id,
                    sid,
                    course_id,
                    lesson_id,
                    verified["watch_percentage"],
                    verified["watch_percentage"],
                    verified["last_position_seconds"],
                    verified["duration_seconds"],
                    json.dumps(verified["watched_buckets"]),
                    verified["is_completed"],
                    verified["is_completed"],
                    active_completed,
                    latest_quiz_score,
                    json.dumps(merged_pages),
                ),
            )
            saved = cur.fetchone()
    return {
        "configured": True,
        "ok": True,
        "progress": {**saved, "playlist_item_id": saved["lesson_id"]} if saved else None,
    }


@app.post("/api/progress")
def upsert_progress(payload: ProgressUpsertPayload):
    if not payload.lesson_id:
        raise HTTPException(status_code=400, detail="Missing lesson_id")
    return _save_verified_progress(
        student_id=payload.student_id,
        lesson_id=payload.lesson_id,
        course_id=payload.course_id,
        last_pos=payload.last_position_seconds,
        duration_sec=payload.duration_seconds,
        watched_buckets=payload.watched_buckets,
        active_completed=payload.active_learning_completed,
        latest_quiz_score=payload.latest_quiz_score,
        read_pages=payload.read_pages,
    )


@app.post("/api/progress/{lesson_id}/video-complete")
def upsert_video_progress(lesson_id: str, payload: ProgressUpsertPayload):
    return _save_verified_progress(
        student_id=payload.student_id,
        lesson_id=lesson_id,
        course_id=payload.course_id,
        last_pos=payload.last_position_seconds,
        duration_sec=payload.duration_seconds,
        watched_buckets=payload.watched_buckets,
    )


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


@app.get("/api/media/{asset_id}")
def get_protected_media(
    asset_id: str,
    role: str = Query(default="student"),
    student_id: str = Query(default=""),
    course_id: str = Query(default=""),
    lesson_id: str = Query(default=""),
    download: bool = Query(default=False),
    response: Response = None,
):
    clean_role = (role or "student").strip().lower()
    is_privileged = clean_role in ("teacher", "admin")

    if not is_privileged:
        if download:
            raise HTTPException(status_code=403, detail="Downloads are disabled for students.")
        conn = get_db_conn()
        if conn is not None and lesson_id and student_id:
            sid = canonical_student_id(student_id)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT id, module_id, order_index, lock_mode FROM lessons WHERE id = %s",
                        (lesson_id,),
                    )
                    lesson = cur.fetchone()
                    if lesson and (lesson.get("lock_mode") or "sequential") != "unlocked":
                        cur.execute(
                            """
                            SELECT id FROM lessons
                            WHERE course_id = %s AND module_id = %s AND order_index < %s
                            ORDER BY order_index DESC LIMIT 1
                            """,
                            (course_id, lesson.get("module_id"), lesson.get("order_index", 1)),
                        )
                        prev_lesson = cur.fetchone()
                        if prev_lesson:
                            cur.execute(
                                """
                                SELECT video_completed, is_completed, active_learning_completed
                                FROM lesson_progress
                                WHERE student_id = %s AND lesson_id = %s
                                """,
                                (sid, prev_lesson["id"]),
                            )
                            prev_prog = cur.fetchone() or {}
                            if not (
                                (prev_prog.get("video_completed") or prev_prog.get("is_completed"))
                                and prev_prog.get("active_learning_completed")
                            ):
                                raise HTTPException(
                                    status_code=403,
                                    detail="Complete the previous sub-module before accessing this media.",
                                )

    disposition = f'attachment; filename="{asset_id}"' if (is_privileged and download) else "inline"
    cache_control = "private, max-age=300" if is_privileged else "no-store, no-cache, must-revalidate, private"
    if response is not None:
        response.headers["Content-Disposition"] = disposition
        response.headers["Cache-Control"] = cache_control
    return {
        "ok": True,
        "asset_id": asset_id,
        "role": clean_role,
        "disposition": "attachment" if (is_privileged and download) else "inline",
        "cache_control": cache_control,
    }

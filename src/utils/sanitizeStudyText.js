// src/utils/sanitizeStudyText.js
// Global sanitizer stripping PDF filenames, page numbers, chunk IDs, and TOC dot-leader dumps
// from student-facing Flashcards, Quiz MCQs, and Quiz Analytics.

const KNOWN_RAW_DOC_TITLES =
  /\b(?:AlgorithmsNotesForProfessionals|CSSNotesForProfessionals|GitNotesForProfessionals|JavaScriptNotesForProfessionals|PythonNotesForProfessionals|NodeJSNotesForProfessionals)\b/gi;

const COPYRIGHT_BOILERPLATE_PATTERNS = [
  /[^.!?\n]*unofficial free book created for educational purposes[^.!?\n]*[.!?]?/gi,
  /[^.!?\n]*All trademarks and registered trademarks[^.!?\n]*[.!?]?/gi,
  /[^.!?\n]*neither affiliated with nor endorsed by[^.!?\n]*[.!?]?/gi,
  /\bStack\s*Overflow\b[^.!?\n]*[.!?]?/gi,
  /\bISBN[\s:-]*[\dX-]+\b/gi,
  /\(\s*Case\s+\d+\s*\)/gi,
];

export function sanitizeStudyText(text = '') {
  if (!text) return '';
  let out = String(text);

  for (const rx of COPYRIGHT_BOILERPLATE_PATTERNS) {
    out = out.replace(rx, '');
  }

  // 1. Strip TOC dot-leader dumps e.g. "(......... Section 12.2: A* Pathfinding...)" or "...... Section 12.2:"
  out = out.replace(/\(\s*\.{3,}[^)]*\)/g, '');
  out = out.replace(/\.{3,}\s*(?:Section\s+[\d.]+:?)?/gi, '');

  // 2. Strip bracketed and parenthetical page/chunk/PDF markers
  out = out.replace(/\[[^\]]*(?:p\.|pages?|chunk|chk)[^\]]*\]/gi, '');
  out = out.replace(
    /\([^\)]*(?:\.pdf|p\.\s*\d+|pages?\s*\d+(?:\s*[–-]\s*\d+)?|chunk[_\s-]?\d+|concept\s+sections?)[^\)]*\)/gi,
    ''
  );

  // 3. Strip "In \"AlgorithmsNotesForProfessionals\"," / "in Page 3 of ..." / quoted raw PDF titles
  out = out.replace(/\bIn\s+["'“”]?[\w\-.\s]*NotesForProfessionals["'“”]?[,:\s]*/gi, '');
  out = out.replace(/\b(?:in|on|from)\s+Pages?\s+\d+(?:\s*[–-]\s*\d+)?(?:\s+of\b)?/gi, '');
  out = out.replace(KNOWN_RAW_DOC_TITLES, '');
  out = out.replace(/["'“”][^"'“”]*\.pdf["'“”]/gi, '');
  out = out.replace(/\b[\w\-./]+\.pdf\b/gi, '');

  // 4. Strip chunk IDs, page numbers, and concept section counts
  out = out.replace(/\b(?:mat-[a-z0-9-]+_)?(?:chunk|chk)[_\s-]?\d+\b/gi, '');
  out = out.replace(/\bPages?\s+\d+(?:\s*[–-]\s*\d+)?\b/gi, '');
  out = out.replace(/\bp\.\s*\d+\b/gi, '');
  out = out.replace(/\b\d+\s+concept\s+sections?\b/gi, '');

  // 5. Clean leftover empty parens, orphaned prepositions/punctuation, and extra whitespace
  out = out.replace(/\(\s*\)/g, '');
  out = out.replace(/\b(?:In|From|Of)\s*([,.:;])/gi, '$1');
  out = out.replace(/^[\s,.:;\-–]+/, '');
  out = out.replace(/\s{2,}/g, ' ');
  out = out.replace(/\s+([.,;?!])/g, '$1');

  return out.trim();
}

export function sanitizeMcq(q) {
  if (!q) return q;
  return {
    ...q,
    question: sanitizeStudyText(q.question || ''),
    options: Array.isArray(q.options) ? q.options.map((o) => sanitizeStudyText(o)) : [],
    explanation: sanitizeStudyText(q.explanation || ''),
    conceptTag: sanitizeStudyText(q.conceptTag || ''),
  };
}

export function sanitizeFlashcard(card) {
  if (!card) return card;
  return {
    ...card,
    concept_tag: sanitizeStudyText(card.concept_tag || card.conceptTag || 'Core Concept'),
    front_prompt: sanitizeStudyText(card.front_prompt || card.frontPrompt || ''),
    back_explanation: sanitizeStudyText(card.back_explanation || card.backExplanation || ''),
  };
}

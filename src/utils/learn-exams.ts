import { COURSE_CODE_PATTERN } from "./course-exams";

// Plain text needs a digit to distinguish course codes from ordinary words.
// Explicit @mentions can also identify all-letter codes.
const codeToken =
  /(?<![\p{L}\p{N}_])(@?)([a-z][a-z0-9]{4,5})(?![\p{L}\p{N}_])/giu;
const examQuestion =
  /(?<!\p{L})(?:om|sal|övnings|gamla|exempel|slut|del)?tent(?:a|or|amen|amina)\p{L}*|(?<!\p{L})(?:past |practice |final |midterm )?exams?\b/iu;

export function learnExamTarget(
  text: string,
  name: string | undefined,
  courses: { code: string }[],
  previousQuestion = "",
) {
  // A student may answer a request for the missing course code with just "TATA41".
  const clarification =
    /^@?[a-z][a-z0-9]{4,5}[.!]?$/i.test(text.trim()) &&
    examQuestion.test(previousQuestion);
  if (!examQuestion.test(text) && !clarification) return null;
  const codes = new Set<string>();
  for (const [, mention, token] of text.matchAll(codeToken)) {
    if (token && (mention || /\d/.test(token))) codes.add(token.toUpperCase());
  }
  if (clarification && !codes.size) return null;
  if (codes.size > 1) return { code: null };
  const saved = name?.trim().toUpperCase();
  const fallback =
    saved && COURSE_CODE_PATTERN.test(saved) && /^[A-Z].*\d/.test(saved)
      ? saved
      : courses.length === 1
        ? courses[0]!.code
        : null;
  return { code: [...codes][0] ?? fallback };
}

const MAX_LEARN_EXAMS = 10;

export function learnExamLimit(text: string) {
  const match = text.match(
    /\b(?:senaste|nyaste|latest|last|most recent)\s+([1-9]\d*)\s+(?:tent|exam)/i,
  );
  return match ? Math.min(Number(match[1]), MAX_LEARN_EXAMS) : MAX_LEARN_EXAMS;
}

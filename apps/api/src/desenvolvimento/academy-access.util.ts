import type { AcademyExercise, AcademyLessonBody } from './content/learning-content.types';

export const FOOTBALL_ENGLISH_CONTENT_KEY = 'cup360-english-football-v1';
export const FOOTBALL_PASSING_SCORE = 70;

export function canPreviewOfficialCourse(input: {
  isSuperAdmin: boolean;
  isCourseAdmin: boolean;
}): boolean {
  return input.isSuperAdmin || input.isCourseAdmin;
}

export function assertSingleActiveEnrollment(existingId: string | null): string | null {
  return existingId;
}

export function completionEligible(input: {
  requiredLessonIds: string[];
  completedLessonIds: string[];
  requiredQuizLessonIds: string[];
  passedQuizLessonIds: string[];
  finalPassed: boolean;
}): boolean {
  const completed = new Set(input.completedLessonIds);
  const passed = new Set(input.passedQuizLessonIds);
  const lessonsDone = input.requiredLessonIds.every((id) => completed.has(id));
  const quizzesDone = input.requiredQuizLessonIds.every((id) => passed.has(id));
  return lessonsDone && quizzesDone && input.finalPassed;
}

export function sanitizeLiveMeta(meta: unknown): unknown {
  if (!meta || typeof meta !== 'object') return meta ?? null;
  const record = meta as { academy?: AcademyLessonBody };
  if (!record.academy) return meta;
  return { ...record, academy: stripAcademyForLearner(record.academy) };
}

export function stripAcademyForLearner(body: AcademyLessonBody): Omit<AcademyLessonBody, 'exercises'> & {
  exercises: Array<Omit<AcademyExercise, 'answer'>>;
} {
  return {
    ...body,
    exercises: body.exercises.map(({ answer: _answer, ...rest }) => rest),
  };
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.?!]/g, '');
}

export function gradeAcademyExercise(
  exercise: AcademyExercise,
  response: { selectedIndex?: number; value?: boolean | string; pairs?: Record<string, string> },
): { correct: boolean; explanation: string } {
  let correct = false;
  if (exercise.type === 'mc') {
    correct = response.selectedIndex === exercise.answer;
  } else if (exercise.type === 'tf') {
    correct = response.value === exercise.answer;
  } else if (exercise.type === 'fill') {
    correct = normalizeText(String(response.value ?? '')) === normalizeText(String(exercise.answer));
  } else if (exercise.type === 'match_en_pt' || exercise.type === 'match_pt_en') {
    const expected = exercise.answer as Record<string, string>;
    const got = response.pairs ?? {};
    correct =
      Object.keys(expected).length > 0 &&
      Object.keys(expected).every((key) => normalizeText(got[key] ?? '') === normalizeText(expected[key] ?? ''));
  }
  return { correct, explanation: exercise.explanation };
}

export function workloadMinutes(lessons: Array<{ estimatedMinutes?: number | null }>): number {
  return lessons.reduce((sum, lesson) => sum + (lesson.estimatedMinutes ?? 0), 0);
}

export function buildCertificateNumber(year: number, serial: string): string {
  return `CUP360-ENG-${year}-${serial}`;
}

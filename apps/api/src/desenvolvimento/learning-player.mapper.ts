import type { AcademyLessonBody, LearningContentManifest } from './content/learning-content.types';
import { sanitizeLiveMeta, stripAcademyForLearner, workloadMinutes } from './academy-access.util';

type QuizQuestion = {
  id: string;
  sortOrder?: number;
  question: string;
  payload?: unknown;
  options?: string[];
};

export function publicQuiz(questions: QuizQuestion[], passingScore: number, maxAttempts: number, id: string) {
  return {
    id,
    passingScore,
    maxAttempts,
    questions: questions.map((question) => ({
      id: question.id,
      sortOrder: question.sortOrder ?? 0,
      question: question.question,
      options:
        question.options ??
        ((question.payload as { options?: string[] } | undefined)?.options ?? []),
    })),
  };
}

export function manifestToPreview(manifest: LearningContentManifest) {
  const lessons = manifest.modules.flatMap((module) =>
    (module.lessons ?? []).map((lesson) => ({
      id: lesson.contentKey,
      contentKey: lesson.contentKey,
      moduleId: module.contentKey,
      moduleTitle: module.title,
      title: lesson.title,
      sortOrder: lesson.sortOrder,
      lessonType: lesson.lessonType,
      contentHtml: lesson.contentHtml ?? null,
      liveMeta: sanitizeLiveMeta(lesson.live),
      academy: lesson.live?.academy ? stripAcademyForLearner(lesson.live.academy) : null,
      estimatedMinutes: lesson.estimatedMinutes ?? null,
      fileUrl: null,
      externalUrl: lesson.externalUrl ?? null,
      mimeType: null,
      progress: null,
      quiz: lesson.quiz
        ? publicQuiz(
            (lesson.quiz.questions ?? []).map((question) => ({
              id: question.contentKey,
              sortOrder: question.sortOrder,
              question: question.question,
              options: question.options,
            })),
            lesson.quiz.passingScore ?? 70,
            lesson.quiz.maxAttempts ?? 3,
            `${lesson.contentKey}-quiz`,
          )
        : null,
    })),
  );
  const contentLessons = lessons.filter((lesson) => lesson.lessonType !== 'QUIZ');
  return {
    preview: true as const,
    enrollment: null,
    course: {
      id: manifest.course.contentKey,
      contentKey: manifest.course.contentKey,
      title: manifest.course.title,
      subtitle: manifest.course.subtitle ?? null,
      description: manifest.course.description ?? null,
      category: manifest.course.category ?? null,
      level: 'Iniciante',
      certificateAvailable: manifest.course.contentKey === 'cup360-english-football-v1',
      passingScore: 70,
      moduleCount: manifest.modules.length,
      lessonCount: contentLessons.length,
      assessmentCount: lessons.length - contentLessons.length,
      estimatedMinutes: workloadMinutes(contentLessons),
      modules: manifest.modules.map((module) => ({
        id: module.contentKey,
        title: module.title,
        sortOrder: module.sortOrder,
        lessons: (module.lessons ?? []).map((lesson) => ({
          id: lesson.contentKey,
          title: lesson.title,
        })),
      })),
    },
    lessons,
  };
}

export function officialSummary(manifest: LearningContentManifest) {
  const preview = manifestToPreview(manifest);
  return {
    contentKey: manifest.course.contentKey,
    title: manifest.course.title,
    subtitle: manifest.course.subtitle ?? null,
    description: manifest.course.description ?? null,
    category: manifest.course.category ?? null,
    level: 'Iniciante',
    moduleCount: preview.course.moduleCount,
    lessonCount: preview.course.lessonCount,
    assessmentCount: preview.course.assessmentCount,
    estimatedMinutes: preview.course.estimatedMinutes,
    certificateAvailable: preview.course.certificateAvailable,
    passingScore: 70,
  };
}

export function academyFromLiveMeta(liveMeta: unknown): ReturnType<typeof stripAcademyForLearner> | null {
  const academy = (liveMeta as { academy?: AcademyLessonBody } | null)?.academy;
  return academy ? stripAcademyForLearner(academy) : null;
}

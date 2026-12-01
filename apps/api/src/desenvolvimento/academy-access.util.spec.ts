import { buildFootballEnglishManifest } from './content/football-english-course';
import { manifestToPreview } from './learning-player.mapper';
import {
  buildCertificateNumber,
  completionEligible,
  gradeAcademyExercise,
  stripAcademyForLearner,
} from './academy-access.util';
import { canSeePublishedCourse, scoreQuizAttempt } from './desenvolvimento.util';

describe('academia de desenvolvimento', () => {
  it('mostra curso oficial publicado e recusa outra empresa', () => {
    expect(canSeePublishedCourse({ status: 'published', tenantId: null }, ['empresa-a'])).toBe(true);
    expect(canSeePublishedCourse({ status: 'draft', tenantId: null }, null)).toBe(false);
    expect(canSeePublishedCourse({ status: 'published', tenantId: 'empresa-b' }, ['empresa-a'])).toBe(false);
    expect(canSeePublishedCourse({ status: 'published', tenantId: 'empresa-a' }, ['empresa-a'])).toBe(true);
  });

  it('reprova avaliação abaixo de 70 e aprova no limite', () => {
    const questions = [
      { id: 'q1', payload: { correctIndex: 0 } },
      { id: 'q2', payload: { correctIndex: 1 } },
    ];
    const failed = scoreQuizAttempt(
      questions,
      [
        { questionId: 'q1', selectedIndex: 1 },
        { questionId: 'q2', selectedIndex: 1 },
      ],
      70,
    );
    expect(failed.score).toBe(50);
    expect(failed.passed).toBe(false);
    const passed = scoreQuizAttempt(
      questions,
      [
        { questionId: 'q1', selectedIndex: 0 },
        { questionId: 'q2', selectedIndex: 1 },
      ],
      70,
    );
    expect(passed.passed).toBe(true);
  });

  it('só conclui com aulas, módulos e prova final', () => {
    expect(
      completionEligible({
        requiredLessonIds: ['l1'],
        completedLessonIds: ['l1'],
        requiredQuizLessonIds: ['q1'],
        passedQuizLessonIds: ['q1'],
        finalPassed: true,
      }),
    ).toBe(true);
    expect(
      completionEligible({
        requiredLessonIds: ['l1'],
        completedLessonIds: ['l1'],
        requiredQuizLessonIds: ['q1'],
        passedQuizLessonIds: [],
        finalPassed: false,
      }),
    ).toBe(false);
  });

  it('não envia a resposta do exercício antes da correção', () => {
    const body = stripAcademyForLearner({
      objectives: ['Cumprimentar'],
      vocabulary: [],
      examples: [],
      dialogue: [],
      grammar: 'I am',
      context: 'Treino',
      exercises: [
        {
          id: 'ex',
          type: 'mc',
          prompt: 'Pergunta',
          options: ['a', 'b'],
          answer: 0,
          explanation: 'Porque a.',
        },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('"answer"');
    expect(gradeAcademyExercise(
      {
        id: 'ex',
        type: 'fill',
        prompt: 'Complete',
        answer: 'Good morning',
        explanation: 'Cumprimento da manhã.',
      },
      { value: 'good morning' },
    ).correct).toBe(true);
  });

  it('o curso de futebol tem 8 módulos, 24 aulas e prova final de 20 questões', () => {
    const manifest = buildFootballEnglishManifest();
    const contentModules = manifest.modules.filter((module) => module.contentKey !== 'final-assessment');
    const lessons = contentModules.flatMap((module) => module.lessons ?? []);
    const textLessons = lessons.filter((lesson) => lesson.lessonType === 'TEXT');
    const moduleQuizzes = lessons.filter((lesson) => lesson.lessonType === 'QUIZ');
    const finalQuiz = manifest.modules.find((module) => module.contentKey === 'final-assessment')?.lessons?.[0];
    expect(contentModules).toHaveLength(8);
    expect(textLessons).toHaveLength(24);
    expect(moduleQuizzes).toHaveLength(8);
    expect(moduleQuizzes.every((quiz) => (quiz.quiz?.questions?.length ?? 0) >= 5)).toBe(true);
    expect(finalQuiz?.quiz?.questions).toHaveLength(20);
    expect(finalQuiz?.quiz?.passingScore).toBe(70);
    const preview = manifestToPreview(manifest);
    expect(preview.preview).toBe(true);
    expect(preview.enrollment).toBeNull();
    expect(JSON.stringify(preview.lessons)).not.toContain('correctIndex');
  });

  it('não duplica o número do certificado e mantém o formato', () => {
    expect(buildCertificateNumber(2026, 'AB12CD')).toBe('CUP360-ENG-2026-AB12CD');
  });
});

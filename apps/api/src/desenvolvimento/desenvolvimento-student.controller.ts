import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { DesenvolvimentoService } from './desenvolvimento.service';
import type { QuizAnswerInput } from './desenvolvimento.util';

type ReqUser = Request & { user?: { sub?: string; role?: string } };

@Controller('desenvolvimento')
@UseGuards(JwtAuthGuard, DashboardRolesGuard, ModuleAccessGuard)
@RequireModule('desenvolvimento')
export class DesenvolvimentoStudentController {
  constructor(private readonly service: DesenvolvimentoService) {}

  private actor(req: ReqUser) {
    return { sub: req.user?.sub ?? '', role: req.user?.role };
  }

  @Get('official-courses')
  officialCourses(@Req() req: ReqUser) {
    return this.service.listOfficialCourses(this.actor(req));
  }

  @Get('preview/:contentKey')
  preview(@Req() req: ReqUser, @Param('contentKey') contentKey: string) {
    return this.service.getOfficialPreview(this.actor(req), contentKey);
  }

  @Post('preview/:contentKey/lessons/:lessonKey/quiz')
  previewQuiz(
    @Req() req: ReqUser,
    @Param('contentKey') contentKey: string,
    @Param('lessonKey') lessonKey: string,
    @Body() body: { answers: QuizAnswerInput[] },
  ) {
    return this.service.gradePreviewQuiz(this.actor(req), contentKey, lessonKey, body.answers ?? []);
  }

  @Post('preview/:contentKey/lessons/:lessonKey/exercises/:exerciseId')
  previewExercise(
    @Req() req: ReqUser,
    @Param('contentKey') contentKey: string,
    @Param('lessonKey') lessonKey: string,
    @Param('exerciseId') exerciseId: string,
    @Body() body: { selectedIndex?: number; value?: boolean | string; pairs?: Record<string, string> },
  ) {
    return this.service.gradePreviewExercise(this.actor(req), contentKey, lessonKey, exerciseId, body);
  }

  @Post('courses/:courseId/enroll')
  enroll(@Req() req: ReqUser, @Param('courseId') courseId: string) {
    return this.service.enroll(this.actor(req), courseId);
  }

  @Get('certificates')
  certificates(@Req() req: ReqUser) {
    return this.service.listMyCertificates(this.actor(req));
  }

  @Get('certificates/:certificateId')
  certificate(@Req() req: ReqUser, @Param('certificateId') certificateId: string) {
    return this.service.getMyCertificate(this.actor(req), certificateId);
  }

  @Post('enrollments/:enrollmentId/lessons/:lessonId/exercises/:exerciseId')
  gradeExercise(
    @Req() req: ReqUser,
    @Param('enrollmentId') enrollmentId: string,
    @Param('lessonId') lessonId: string,
    @Param('exerciseId') exerciseId: string,
    @Body() body: { selectedIndex?: number; value?: boolean | string; pairs?: Record<string, string> },
  ) {
    return this.service.gradeExercise(this.actor(req), enrollmentId, lessonId, exerciseId, body);
  }

  @Get('hub')
  hub(@Req() req: ReqUser) {
    return this.service.getStudentHub(this.actor(req));
  }

  @Get('my-courses')
  myCourses(@Req() req: ReqUser) {
    return this.service.listMyCourses(this.actor(req));
  }

  @Get('catalog')
  catalog(@Req() req: ReqUser) {
    return this.service.listCatalog(this.actor(req));
  }

  @Get('courses/:courseId/player')
  player(@Req() req: ReqUser, @Param('courseId') courseId: string) {
    return this.service.getPlayer(this.actor(req), courseId);
  }

  @Post('enrollments/:enrollmentId/lessons/:lessonId/touch')
  touchLesson(
    @Req() req: ReqUser,
    @Param('enrollmentId') enrollmentId: string,
    @Param('lessonId') lessonId: string,
  ) {
    return this.service.touchLesson(this.actor(req), enrollmentId, lessonId);
  }

  @Post('enrollments/:enrollmentId/lessons/:lessonId/complete')
  completeLesson(
    @Req() req: ReqUser,
    @Param('enrollmentId') enrollmentId: string,
    @Param('lessonId') lessonId: string,
  ) {
    return this.service.completeLesson(this.actor(req), enrollmentId, lessonId);
  }

  @Post('enrollments/:enrollmentId/lessons/:lessonId/quiz/submit')
  submitQuiz(
    @Req() req: ReqUser,
    @Param('enrollmentId') enrollmentId: string,
    @Param('lessonId') lessonId: string,
    @Body() body: { answers: QuizAnswerInput[] },
  ) {
    return this.service.submitQuiz(
      this.actor(req),
      enrollmentId,
      lessonId,
      body.answers ?? [],
    );
  }
}

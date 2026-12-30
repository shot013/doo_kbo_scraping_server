import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import { AskGradingService } from '../../ask-record/application/ask-grading.service';
import {
  parseAdminPage,
  parseAdminRange,
  parseAskQuestionFilter,
  parseQuestionId,
} from './admin-query';

type Q = Record<string, string | undefined>;

/**
 * 관리자 웹 "앱 > AI 질문" 탭(KAN-187). 질문 글이 브라우저 캐시에 남지 않게 no-store로 보낸다.
 * 서버 CORS가 GET·POST만 허용하므로 채점 저장도 POST다.
 */
@Controller('admin/ask-record')
@UseGuards(AdminAuthGuard)
export class AdminAskRecordController {
  constructor(private readonly grading: AskGradingService) {}

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  summary(@Query() q: Q) {
    return this.grading.summary(parseAdminRange(q.from, q.to));
  }

  @Get('questions')
  @Header('Cache-Control', 'no-store')
  questions(@Query() q: Q) {
    return this.grading.questions(
      parseAdminRange(q.from, q.to),
      parseAskQuestionFilter(q.filter),
      parseAdminPage(q.page, q.limit),
    );
  }

  @Get('questions/next')
  @Header('Cache-Control', 'no-store')
  next(@Query() q: Q) {
    return this.grading.next(
      parseAdminRange(q.from, q.to),
      q.after ? parseQuestionId('after', q.after) : undefined,
    );
  }

  @Get('questions/:id')
  @Header('Cache-Control', 'no-store')
  question(@Param('id') id: string) {
    return this.grading.question(parseQuestionId('id', id));
  }

  @Post('questions/:id/grade')
  @HttpCode(200)
  grade(@Param('id') id: string, @Body() body: unknown) {
    return this.grading.grade(parseQuestionId('id', id), body);
  }
}

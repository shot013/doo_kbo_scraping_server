import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { QUESTION_LOG_REPOSITORY } from '../domain/repositories/question-log.repository';
import type { QuestionLogRepository } from '../domain/repositories/question-log.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
export const QUESTION_RETENTION_DAYS = 90;

@Injectable()
export class AskRecordRetention {
  private readonly logger = new Logger(AskRecordRetention.name);

  constructor(
    @Inject(QUESTION_LOG_REPOSITORY)
    private readonly repository: QuestionLogRepository,
  ) {}

  /** 새벽에 90일 지난 질문 기록을 지운다(처리방침의 보관 기간). */
  @Cron('0 50 4 * * *', { timeZone: 'Asia/Seoul' })
  async run(now: Date = new Date()): Promise<void> {
    const before = new Date(now.getTime() - QUESTION_RETENTION_DAYS * DAY_MS);
    try {
      const deleted = await this.repository.deleteBefore(before);
      this.logger.log(`deleted ${deleted} ask-record questions`);
    } catch (err) {
      this.logger.error(
        `ask-record retention failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

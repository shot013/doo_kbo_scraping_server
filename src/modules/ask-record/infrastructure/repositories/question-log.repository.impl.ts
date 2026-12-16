import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, MoreThanOrEqual, Repository } from 'typeorm';
import type { FeedbackRating } from '../../domain/ask-record';
import type {
  QuestionLogCreate,
  QuestionLogRepository,
  QuestionLogResult,
  RatingOutcome,
} from '../../domain/repositories/question-log.repository';
import { AskRecordQuestionOrmEntity } from '../orm/ask-record-question.orm-entity';

@Injectable()
export class QuestionLogRepositoryImpl implements QuestionLogRepository {
  constructor(
    @InjectRepository(AskRecordQuestionOrmEntity)
    private readonly orm: Repository<AskRecordQuestionOrmEntity>,
  ) {}

  async create(entry: QuestionLogCreate): Promise<string> {
    const saved = await this.orm.save(
      this.orm.create({
        id: randomUUID(),
        installId: entry.installId,
        question: entry.question,
        status: 'PENDING',
      }),
    );
    return saved.id;
  }

  async complete(id: string, result: QuestionLogResult): Promise<void> {
    await this.orm.update(
      { id },
      {
        status: result.status,
        sql: result.sql,
        model: result.model,
        attempts: result.attempts,
        rowCount: result.rowCount,
        answer: result.answer,
        error: result.error?.slice(0, 255) ?? null,
        cached: result.cached,
        latencyMs: result.latencyMs,
        costUsd: result.costUsd.toFixed(6),
      },
    );
  }

  countSince(since: Date, installId?: string): Promise<number> {
    return this.orm.count({
      where: {
        createdAt: MoreThanOrEqual(since),
        ...(installId ? { installId } : {}),
      },
    });
  }

  async rate(
    id: string,
    installId: string,
    rating: FeedbackRating,
  ): Promise<RatingOutcome> {
    const result = await this.orm.update(
      { id, installId, rating: IsNull() },
      { rating, ratedAt: new Date() },
    );
    if ((result.affected ?? 0) > 0) return 'saved';
    const exists = await this.orm.exists({ where: { id, installId } });
    return exists ? 'already_rated' : 'not_found';
  }

  async deleteBefore(before: Date): Promise<number> {
    const result = await this.orm.delete({ createdAt: LessThan(before) });
    return result.affected ?? 0;
  }
}

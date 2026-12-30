import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AskGradingService } from './application/ask-grading.service';
import { AskRecordController } from './application/ask-record.controller';
import { AskRecordRetention } from './application/ask-record.retention';
import { AskRecordService } from './application/ask-record.service';
import { LocalModelWarmer } from './application/local-model-warmer';
import { ANSWER_CACHE } from './domain/ports/answer-cache.port';
import { ANSWER_WRITER } from './domain/ports/answer-writer.port';
import { RECORD_QUERY } from './domain/ports/record-query.port';
import { SQL_MODEL_CHAIN } from './domain/ports/sql-model.port';
import { QUESTION_GRADING_REPOSITORY } from './domain/repositories/question-grading.repository';
import { QUESTION_LOG_REPOSITORY } from './domain/repositories/question-log.repository';
import { MemoryAnswerCache } from './infrastructure/cache/answer-cache';
import { ClaudeAnswerWriter } from './infrastructure/llm/claude-answer-writer';
import {
  HaikuSqlModel,
  LocalSqlModel,
  SonnetSqlModel,
} from './infrastructure/llm/sql-models';
import { AskRecordGradeOrmEntity } from './infrastructure/orm/ask-record-grade.orm-entity';
import { AskRecordQuestionOrmEntity } from './infrastructure/orm/ask-record-question.orm-entity';
import { RecordQueryRunner } from './infrastructure/query/record-query.runner';
import { QuestionGradingRepositoryImpl } from './infrastructure/repositories/question-grading.repository.impl';
import { QuestionLogRepositoryImpl } from './infrastructure/repositories/question-log.repository.impl';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AskRecordQuestionOrmEntity,
      AskRecordGradeOrmEntity,
    ]),
  ],
  controllers: [AskRecordController],
  providers: [
    AskRecordService,
    AskGradingService,
    AskRecordRetention,
    LocalSqlModel,
    LocalModelWarmer,
    HaikuSqlModel,
    SonnetSqlModel,
    {
      provide: SQL_MODEL_CHAIN,
      inject: [LocalSqlModel, HaikuSqlModel, SonnetSqlModel],
      useFactory: (
        local: LocalSqlModel,
        haiku: HaikuSqlModel,
        sonnet: SonnetSqlModel,
      ) => [local, haiku, sonnet],
    },
    { provide: ANSWER_CACHE, useClass: MemoryAnswerCache },
    { provide: ANSWER_WRITER, useClass: ClaudeAnswerWriter },
    { provide: RECORD_QUERY, useClass: RecordQueryRunner },
    { provide: QUESTION_LOG_REPOSITORY, useClass: QuestionLogRepositoryImpl },
    {
      provide: QUESTION_GRADING_REPOSITORY,
      useClass: QuestionGradingRepositoryImpl,
    },
  ],
  exports: [AskGradingService],
})
export class AskRecordModule {}

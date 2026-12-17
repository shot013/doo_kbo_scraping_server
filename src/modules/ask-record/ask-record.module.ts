import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AskRecordController } from './application/ask-record.controller';
import { AskRecordRetention } from './application/ask-record.retention';
import { AskRecordService } from './application/ask-record.service';
import { ANSWER_CACHE } from './domain/ports/answer-cache.port';
import { ANSWER_WRITER } from './domain/ports/answer-writer.port';
import { RECORD_QUERY } from './domain/ports/record-query.port';
import { SQL_MODEL_CHAIN } from './domain/ports/sql-model.port';
import { QUESTION_LOG_REPOSITORY } from './domain/repositories/question-log.repository';
import { MemoryAnswerCache } from './infrastructure/cache/answer-cache';
import { ClaudeAnswerWriter } from './infrastructure/llm/claude-answer-writer';
import { LocalModelWarmer } from './infrastructure/llm/local-model-warmer';
import {
  HaikuSqlModel,
  LocalSqlModel,
  SonnetSqlModel,
} from './infrastructure/llm/sql-models';
import { AskRecordQuestionOrmEntity } from './infrastructure/orm/ask-record-question.orm-entity';
import { RecordQueryRunner } from './infrastructure/query/record-query.runner';
import { QuestionLogRepositoryImpl } from './infrastructure/repositories/question-log.repository.impl';

@Module({
  imports: [TypeOrmModule.forFeature([AskRecordQuestionOrmEntity])],
  controllers: [AskRecordController],
  providers: [
    AskRecordService,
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
  ],
})
export class AskRecordModule {}

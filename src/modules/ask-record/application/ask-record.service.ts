import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AskAnswer,
  FeedbackRating,
  LimitKind,
  ResultTable,
} from '../domain/ask-record';
import { formatSeasonRange } from '../domain/ask-record';
import { buildBasis } from '../domain/basis';
import { kstDayWindow } from '../domain/daily-window';
import { ANSWER_CACHE } from '../domain/ports/answer-cache.port';
import type { AnswerCache } from '../domain/ports/answer-cache.port';
import { ANSWER_WRITER } from '../domain/ports/answer-writer.port';
import type { AnswerWriter } from '../domain/ports/answer-writer.port';
import { RECORD_QUERY } from '../domain/ports/record-query.port';
import type { RecordQuery } from '../domain/ports/record-query.port';
import { SQL_MODEL_CHAIN } from '../domain/ports/sql-model.port';
import type { SqlModelClient, SqlRepair } from '../domain/ports/sql-model.port';
import { QUESTION_LOG_REPOSITORY } from '../domain/repositories/question-log.repository';
import type {
  QuestionLogRepository,
  QuestionLogResult,
  RatingOutcome,
} from '../domain/repositories/question-log.repository';
import { isEmptyResult, toResultTable } from '../domain/result-table';
import { completeEvidenceColumns } from '../domain/evidence-columns';
import { applyQualifiedDefault } from '../domain/qualified-default';
import { extractModelAnswer } from '../domain/sql-guard';
import { buildSqlSystemPrompt } from '../domain/sql-prompt';
import { suggestionSql } from './suggestions';

/**
 * 하루 횟수 한도(.env, 0이면 제한 없음). 2026-12-16 사용자 결정: 로컬 모델로 돌리는 동안은
 * 질문 데이터를 모으려고 제한을 끈다. 다시 켤 때 기획 값은 설치당 20, 전체 500.
 */
export const INSTALL_DAILY_LIMIT_KEY = 'ASK_RECORD_INSTALL_DAILY_LIMIT';
export const GLOBAL_DAILY_LIMIT_KEY = 'ASK_RECORD_GLOBAL_DAILY_LIMIT';
export const ANSWER_CACHE_TTL_MS = 5 * 60 * 1000;
/**
 * 모델이 형식에 맞지 않는 답이나 실행되지 않는 SQL을 낸 횟수가 이만큼이면 멈춘다
 * (첫 시도 + 다음 모델 1회, 또는 마지막 모델이면 같은 모델에 고쳐 달라고 1회).
 */
export const MAX_BAD_OUTPUTS = 2;
/**
 * 질문을 받은 뒤 이 시간이 지났으면 고쳐 달라고 다시 묻지 않는다. 로컬 모델 제한(15초)을 더해도
 * 앱의 답 기다림 30초 안에 끝나게 한다.
 */
export const REPAIR_DEADLINE_MS = 12_000;
/** 추천 질문을 정해 둔 SQL로 답했을 때 질문 기록의 model 값. */
export const SUGGESTION_MODEL = 'suggestion';

export type AskOutcome =
  | { kind: 'answer'; body: AskAnswer }
  | { kind: 'limited'; limit: LimitKind; retryAfterSeconds: number }
  | { kind: 'error' };

type CachedAnswer = Omit<AskAnswer, 'answerId' | 'question' | 'seasonRange'> & {
  sql: string | null;
  model: string | null;
};

interface Resolution {
  answer: CachedAnswer;
  attempts: number;
  costUsd: number;
}

class AskFailure extends Error {
  constructor(
    message: string,
    readonly attempts: number,
    readonly costUsd: number,
    readonly lastSql: string | null,
  ) {
    super(message);
  }
}

@Injectable()
export class AskRecordService {
  private readonly logger = new Logger(AskRecordService.name);

  constructor(
    @Inject(QUESTION_LOG_REPOSITORY)
    private readonly log: QuestionLogRepository,
    @Inject(SQL_MODEL_CHAIN) private readonly models: SqlModelClient[],
    @Inject(ANSWER_WRITER) private readonly answerWriter: AnswerWriter,
    @Inject(RECORD_QUERY) private readonly recordQuery: RecordQuery,
    @Inject(ANSWER_CACHE) private readonly cache: AnswerCache,
    private readonly config: ConfigService,
  ) {}

  /** 키·읽기 전용 계정이 갖춰졌는지. 없으면 질문을 받지 않는다(503). */
  isAvailable(): boolean {
    return (
      this.recordQuery.isConfigured() &&
      this.models.some((model) => model.isConfigured())
    );
  }

  /** 추천 질문 화면의 범위 안내. 읽기 전용 계정이 없거나 조회가 실패하면 null. */
  async seasonRange(): Promise<string | null> {
    if (!this.recordQuery.isConfigured()) return null;
    try {
      return formatSeasonRange(await this.recordQuery.listSeasons());
    } catch (error) {
      this.logger.warn(
        `ask-record seasons failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  /**
   * 질문 때와 같은 지시문을 미리 읽혀 둘 수 있는 모델(로컬)에 보낸다. 미리 읽힌 모델 수를 돌려주고,
   * 실패는 그대로 던진다(LocalModelWarmer가 로그를 남긴다).
   */
  async warmUpModels(now: Date = new Date()): Promise<number> {
    const targets = this.models.filter(
      (model) => model.isConfigured() && 'warmUp' in model,
    );
    if (targets.length === 0 || !this.recordQuery.isConfigured()) return 0;
    const { seasons, baseSeason } = await this.promptSeasons(now);
    const system = buildSqlSystemPrompt(baseSeason, seasons);
    for (const model of targets) await model.warmUp?.(system);
    return targets.length;
  }

  async ask(
    installId: string,
    question: string,
    now: Date = new Date(),
  ): Promise<AskOutcome> {
    const limited = await this.checkDailyLimits(installId, now);
    if (limited) return limited;
    if (!this.isAvailable()) return { kind: 'error' };

    const started = Date.now();
    const id = await this.log.create({ installId, question });
    try {
      const { seasons, baseSeason } = await this.promptSeasons(now);
      const cacheKey = `ask-record:${baseSeason}:${question}`;
      const cached = await this.cache.get<CachedAnswer>(cacheKey);
      const resolution: Resolution = cached
        ? { answer: cached, attempts: 0, costUsd: 0 }
        : await this.resolve(question, baseSeason, seasons);
      if (!cached) {
        await this.cache.set(cacheKey, resolution.answer, ANSWER_CACHE_TTL_MS);
      }
      const { sql, model, ...answer } = resolution.answer;
      await this.complete(id, {
        status: answer.status,
        sql,
        model,
        attempts: resolution.attempts,
        rowCount: answer.rows?.length ?? null,
        answer: answer.answer,
        error: null,
        cached: Boolean(cached),
        latencyMs: Date.now() - started,
        costUsd: resolution.costUsd,
      });
      return {
        kind: 'answer',
        body: {
          ...answer,
          answerId: id,
          question,
          seasonRange: formatSeasonRange(seasons) ?? `${baseSeason} 시즌`,
        },
      };
    } catch (error) {
      const failure = error instanceof AskFailure ? error : null;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`ask-record ${id} failed: ${message}`);
      await this.complete(id, {
        status: 'ERROR',
        sql: failure?.lastSql ?? null,
        model: null,
        attempts: failure?.attempts ?? 0,
        rowCount: null,
        answer: null,
        error: message,
        cached: false,
        latencyMs: Date.now() - started,
        costUsd: failure?.costUsd ?? 0,
      });
      return { kind: 'error' };
    }
  }

  rate(
    answerId: string,
    installId: string,
    rating: FeedbackRating,
  ): Promise<RatingOutcome> {
    return this.log.rate(answerId, installId, rating);
  }

  private async checkDailyLimits(
    installId: string,
    now: Date,
  ): Promise<AskOutcome | null> {
    const installLimit = readLimit(this.config, INSTALL_DAILY_LIMIT_KEY);
    const globalLimit = readLimit(this.config, GLOBAL_DAILY_LIMIT_KEY);
    if (installLimit === 0 && globalLimit === 0) return null;
    const { start, end } = kstDayWindow(now);
    const retryAfterSeconds = Math.ceil((end.getTime() - now.getTime()) / 1000);
    if (
      installLimit > 0 &&
      (await this.log.countSince(start, installId)) >= installLimit
    ) {
      return { kind: 'limited', limit: 'INSTALL_DAILY', retryAfterSeconds };
    }
    if (globalLimit > 0 && (await this.log.countSince(start)) >= globalLimit) {
      return { kind: 'limited', limit: 'GLOBAL_DAILY', retryAfterSeconds };
    }
    return null;
  }

  /** 지시문에 들어갈 시즌 목록과 기준 시즌. 미리 읽히기와 질문이 같은 지시문을 쓰도록 한곳에서 정한다. */
  private async promptSeasons(
    now: Date,
  ): Promise<{ seasons: number[]; baseSeason: number }> {
    const seasons = await this.recordQuery.listSeasons();
    return {
      seasons,
      baseSeason: seasons[seasons.length - 1] ?? now.getFullYear(),
    };
  }

  /**
   * 모델을 순서대로 시도한다. 응답 없음은 다음 모델로 넘기고, 잘못된 답은 MAX_BAD_OUTPUTS번까지 본다.
   * 넘길 다음 모델이 없는 마지막 모델이 잘못된 답을 내면, 오류 문장을 보여 주고 한 번 고치게 한다.
   */
  private async resolve(
    question: string,
    baseSeason: number,
    seasons: number[],
  ): Promise<Resolution> {
    const preset = suggestionSql(question, baseSeason);
    if (preset) {
      return this.answerWith(
        question,
        preset,
        baseSeason,
        SUGGESTION_MODEL,
        0,
        0,
      );
    }
    const system = buildSqlSystemPrompt(baseSeason, seasons);
    const started = Date.now();
    const models = this.models.filter((m) => m.isConfigured());
    let attempts = 0;
    let badOutputs = 0;
    let costUsd = 0;
    let lastSql: string | null = null;
    let lastError = 'no sql model configured';

    for (const [index, model] of models.entries()) {
      let repair: SqlRepair | undefined;
      for (;;) {
        attempts += 1;
        let text: string;
        try {
          const completion = await model.complete(system, question, repair);
          costUsd += completion.costUsd;
          text = completion.text;
        } catch (error) {
          lastError = `${model.name}: ${error instanceof Error ? error.message : String(error)}`;
          break;
        }
        const parsed = extractModelAnswer(text);
        if (parsed.kind === 'OUT_OF_SCOPE' || parsed.kind === 'NO_RECORD') {
          return {
            answer: emptyAnswer(parsed.kind, model.name),
            attempts,
            costUsd,
          };
        }
        let error: string;
        if (parsed.kind === 'invalid') {
          error = parsed.reason;
        } else {
          lastSql = completeEvidenceColumns(
            applyQualifiedDefault(parsed.sql, question),
          );
          try {
            return await this.answerWith(
              question,
              lastSql,
              baseSeason,
              model.name,
              attempts,
              costUsd,
            );
          } catch (caught) {
            error = `sql ${caught instanceof Error ? caught.message : String(caught)}`;
          }
        }
        lastError = `${model.name}: ${error}`;
        badOutputs += 1;
        if (badOutputs >= MAX_BAD_OUTPUTS) {
          throw new AskFailure(lastError, attempts, costUsd, lastSql);
        }
        const isLast = index === models.length - 1;
        const inTime = Date.now() - started < REPAIR_DEADLINE_MS;
        if (repair || !isLast || !inTime) break;
        repair = { previous: text, error };
      }
    }
    throw new AskFailure(lastError, attempts, costUsd, lastSql);
  }

  /** 모델이 쓴 SQL을 읽기 전용 계정으로 실행해 답을 만든다. 실행 오류는 그대로 던진다. */
  private async answerWith(
    question: string,
    sql: string,
    baseSeason: number,
    modelName: string,
    attempts: number,
    costUsd: number,
  ): Promise<Resolution> {
    const raw = await this.recordQuery.run(sql);
    if (isEmptyResult(raw)) {
      return {
        answer: { ...emptyAnswer('NO_RECORD', modelName), sql },
        attempts,
        costUsd,
      };
    }
    const table = toResultTable(raw);
    const basis = buildBasis(sql, baseSeason);
    const written = await this.writeAnswer(question, basis, table);
    return {
      answer: {
        status: 'ANSWERED',
        answer: written.text,
        basis,
        columns: table.columns,
        rows: table.rows,
        hasMore: table.hasMore,
        sql,
        model: modelName,
      },
      attempts,
      costUsd: costUsd + written.costUsd,
    };
  }

  private async writeAnswer(
    question: string,
    basis: string,
    table: ResultTable,
  ): Promise<{ text: string; costUsd: number }> {
    if (!this.answerWriter.isConfigured()) return fallbackAnswer(basis);
    try {
      const written = await this.answerWriter.write(question, basis, table);
      if (written.text.length > 0) return written;
    } catch (error) {
      this.logger.warn(
        `answer writer failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return fallbackAnswer(basis);
  }

  private async complete(id: string, result: QuestionLogResult): Promise<void> {
    try {
      await this.log.complete(id, result);
    } catch (error) {
      this.logger.error(
        `ask-record log update failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/** .env의 횟수 한도. 비었거나 0 이하·숫자가 아니면 0(제한 없음). */
export function readLimit(config: ConfigService, key: string): number {
  const value = Number(config.get<string>(key, '0'));
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function emptyAnswer(
  status: 'OUT_OF_SCOPE' | 'NO_RECORD',
  model: string,
): CachedAnswer {
  return {
    status,
    answer: null,
    basis: null,
    columns: null,
    rows: null,
    hasMore: false,
    sql: null,
    model,
  };
}

function fallbackAnswer(basis: string): { text: string; costUsd: number } {
  return {
    text: `${basis}으로 찾은 기록이에요. 표를 확인해 주세요.`,
    costUsd: 0,
  };
}

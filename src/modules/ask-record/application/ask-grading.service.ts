import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  buildPaginatedResult,
  normalizePagination,
  type PaginatedResult,
} from '../../../common/pagination/pagination';
import {
  answeredBasis,
  Grade,
  GradingTotals,
  ModelGrades,
  parseGradeRequest,
  QuestionCounts,
  QuestionFilter,
  QuestionItem,
  RerunTable,
  rerunnableSql,
  rowCountThen,
} from '../domain/grading';
import { RECORD_QUERY } from '../domain/ports/record-query.port';
import type { RecordQuery } from '../domain/ports/record-query.port';
import { QUESTION_GRADING_REPOSITORY } from '../domain/repositories/question-grading.repository';
import type {
  AskedRange,
  QuestionGradingRepository,
} from '../domain/repositories/question-grading.repository';
import { isEmptyResult, toResultTable } from '../domain/result-table';
import { checkSql } from '../domain/sql-guard';
import { ASK_RECORD_SUGGESTIONS } from './suggestions';

export type AskQuestionFilter = QuestionFilter;

export interface QuestionDetail extends QuestionItem {
  basis: string | null;
  model: string | null;
  answer: string | null;
  sql: string | null;
  rowCountThen: number | null;
  table: RerunTable | null;
}

/**
 * 관리자 웹 AI 질문 채점(KAN-187). 질문 글과 SQL에는 사람이 쓴 말이 들어 있으므로
 * 로그와 오류 메시지에 남기지 않는다.
 */
@Injectable()
export class AskGradingService {
  private readonly logger = new Logger(AskGradingService.name);

  constructor(
    @Inject(QUESTION_GRADING_REPOSITORY)
    private readonly repository: QuestionGradingRepository,
    @Inject(RECORD_QUERY) private readonly recordQuery: RecordQuery,
  ) {}

  async questions(
    range: AskedRange,
    filter: QuestionFilter,
    paging: { page: number; limit: number },
  ): Promise<
    AskedRange & PaginatedResult<QuestionItem> & { counts: QuestionCounts }
  > {
    const { page, limit, skip } = normalizePagination(paging);
    const [data, counts] = await Promise.all([
      this.repository.list(range, filter, ASK_RECORD_SUGGESTIONS, skip, limit),
      this.repository.counts(range),
    ]);
    return {
      ...range,
      ...buildPaginatedResult(data, counts[filter], page, limit),
      counts,
    };
  }

  async next(
    range: AskedRange,
    after: string | undefined,
  ): Promise<{ item: QuestionItem | null }> {
    return { item: await this.repository.nextUngraded(range, after) };
  }

  async question(id: string): Promise<QuestionDetail> {
    const found = await this.repository.find(id, ASK_RECORD_SUGGESTIONS);
    if (!found) throw new NotFoundException('question not found');
    const { rowCount, ...rest } = found;
    const sql = rerunnableSql(found);
    return {
      ...rest,
      basis: answeredBasis(found),
      rowCountThen: rowCountThen({ status: found.status, rowCount }),
      table: sql ? await this.rerun(id, sql) : null,
    };
  }

  async grade(
    id: string,
    body: unknown,
  ): Promise<{ id: string; grade: Grade }> {
    const parsed = parseGradeRequest(body);
    if (!parsed.ok) throw new BadRequestException(parsed.reason);
    const outcome = await this.repository.saveGrade(id, parsed.value);
    if (outcome === 'not_found') {
      throw new NotFoundException('question not found');
    }
    if (outcome === 'not_gradable') {
      throw new ConflictException('question is not gradable');
    }
    return { id, grade: parsed.value };
  }

  async summary(
    range: AskedRange,
  ): Promise<AskedRange & { totals: GradingTotals; models: ModelGrades[] }> {
    const [totals, models] = await Promise.all([
      this.repository.totals(range, ASK_RECORD_SUGGESTIONS),
      this.repository.modelGrades(),
    ]);
    return { ...range, totals, models };
  }

  /** 질문 때와 같은 검사기·읽기 전용 계정·2초 제한을 거친다. 실패해도 나머지 내용은 보여야 해서 던지지 않는다. */
  private async rerun(id: string, stored: string): Promise<RerunTable> {
    const checked = checkSql(stored);
    if (checked.kind !== 'sql' || !this.recordQuery.isConfigured()) {
      this.logger.warn(`ask-record ${id} rerun skipped`);
      return { status: 'FAILED' };
    }
    try {
      const raw = await this.recordQuery.run(checked.sql);
      // 앱이 "기록 없음"으로 답하는 결과(COUNT·SUM 0 포함)는 여기서도 0줄이다.
      if (isEmptyResult(raw)) {
        return {
          status: 'OK',
          columns: [],
          rows: [],
          rowCount: 0,
          hasMore: false,
        };
      }
      const table = toResultTable(raw);
      return { status: 'OK', ...table, rowCount: table.rows.length };
    } catch (error) {
      // DB 오류 문장에는 SQL 속 값이 섞일 수 있어 오류 코드만 남긴다.
      this.logger.warn(`ask-record ${id} rerun failed: ${errorCode(error)}`);
      return { status: 'FAILED' };
    }
  }
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}

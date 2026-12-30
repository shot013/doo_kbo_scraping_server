import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { FeedbackRating } from '../../domain/ask-record';
import type {
  Grade,
  GradingStatus,
  GradingTotals,
  ModelGrades,
  QuestionCounts,
  QuestionFilter,
  QuestionItem,
  StoredQuestion,
} from '../../domain/grading';
import { SUGGESTION_MODEL } from '../../domain/grading';
import type {
  AskedRange,
  GradeOutcome,
  QuestionGradingRepository,
} from '../../domain/repositories/question-grading.repository';
import { AskRecordQuestionOrmEntity } from '../orm/ask-record-question.orm-entity';

interface ItemRow {
  id: string;
  asked_at: Date;
  question: string;
  status: GradingStatus;
  suggestion: boolean;
  rating: FeedbackRating | null;
  gradable: boolean;
  grade: Grade | null;
}

interface DetailRow extends ItemRow {
  sql: string | null;
  model: string | null;
  answer: string | null;
  row_count: number | null;
}

const FROM = `FROM ask_record_questions q
  LEFT JOIN ask_record_grades g ON g.question_id = q.id`;
const IN_RANGE = 'q.created_at >= $1 AND q.created_at < $2';
const GRADABLE = `(q.status IN ('ANSWERED', 'OUT_OF_SCOPE', 'NO_RECORD') AND q.model IS NOT NULL AND q.model <> '${SUGGESTION_MODEL}')`;
const FAILED = `q.status IN ('ERROR', 'PENDING')`;
const UNGRADED = `(${GRADABLE} AND g.grade IS NULL)`;

const FILTERS: Readonly<Record<QuestionFilter, string>> = {
  all: 'true',
  ungraded: UNGRADED,
  wrong: `g.grade = 'WRONG'`,
};

/** 추천 질문인지. 오류·처리 중은 model이 비어 있어 질문 글을 추천 질문 목록과 견준다. */
function isSuggestion(param: string): string {
  return `(COALESCE(q.model, '') = '${SUGGESTION_MODEL}' OR (q.model IS NULL AND q.question = ANY(${param}::text[])))`;
}

function itemColumns(suggestion: string): string {
  return `q.id, q.created_at AS asked_at, q.question,
    CASE WHEN ${FAILED} THEN 'ERROR' ELSE q.status END AS status,
    ${suggestion} AS suggestion, q.rating, ${GRADABLE} AS gradable, g.grade`;
}

function toItem(row: ItemRow): QuestionItem {
  return {
    id: row.id,
    askedAt: row.asked_at,
    question: row.question,
    status: row.status,
    suggestion: row.suggestion,
    rating: row.rating,
    gradable: row.gradable,
    grade: row.grade,
  };
}

@Injectable()
export class QuestionGradingRepositoryImpl implements QuestionGradingRepository {
  constructor(
    @InjectRepository(AskRecordQuestionOrmEntity)
    private readonly orm: Repository<AskRecordQuestionOrmEntity>,
  ) {}

  async list(
    range: AskedRange,
    filter: QuestionFilter,
    suggestions: readonly string[],
    skip: number,
    limit: number,
  ): Promise<QuestionItem[]> {
    const rows = await this.query<ItemRow>(
      `SELECT ${itemColumns(isSuggestion('$3'))} ${FROM}
       WHERE ${IN_RANGE} AND ${FILTERS[filter]}
       ORDER BY q.created_at DESC, q.id DESC OFFSET $4 LIMIT $5`,
      [range.from, range.to, suggestions, skip, limit],
    );
    return rows.map(toItem);
  }

  async counts(range: AskedRange): Promise<QuestionCounts> {
    const [row] = await this.query<QuestionCounts>(
      `SELECT count(*)::int AS "all",
         count(*) FILTER (WHERE ${FILTERS.ungraded})::int AS ungraded,
         count(*) FILTER (WHERE ${FILTERS.wrong})::int AS wrong
       ${FROM} WHERE ${IN_RANGE}`,
      [range.from, range.to],
    );
    return row;
  }

  async nextUngraded(
    range: AskedRange,
    after: string | undefined,
  ): Promise<QuestionItem | null> {
    // 채점 전 질문은 모두 직접 쓴 질문이라 추천 질문 목록이 필요 없다.
    // created_at은 마이크로초까지 있어 값을 주고받지 않고 DB 안에서 견준다.
    const rows = await this.query<ItemRow>(
      `SELECT ${itemColumns('false')} ${FROM}
       LEFT JOIN ask_record_questions cur ON cur.id = $3::uuid
       WHERE ${IN_RANGE} AND ${UNGRADED} AND q.id IS DISTINCT FROM $3::uuid
       ORDER BY COALESCE((q.created_at, q.id) < (cur.created_at, cur.id), false) DESC,
         q.created_at DESC, q.id DESC
       LIMIT 1`,
      [range.from, range.to, after ?? null],
    );
    return rows.length > 0 ? toItem(rows[0]) : null;
  }

  async find(
    id: string,
    suggestions: readonly string[],
  ): Promise<StoredQuestion | null> {
    const rows = await this.query<DetailRow>(
      `SELECT ${itemColumns(isSuggestion('$2'))}, q.sql, q.model, q.answer, q.row_count
       ${FROM} WHERE q.id = $1`,
      [id, suggestions],
    );
    if (rows.length === 0) return null;
    const [row] = rows;
    return {
      ...toItem(row),
      sql: row.sql,
      model: row.model,
      answer: row.answer,
      rowCount: row.row_count,
    };
  }

  /** 한 문장으로 확인과 저장을 함께 한다. 같은 질문을 동시에 채점해도 한 줄만 남는다. */
  async saveGrade(id: string, grade: Grade): Promise<GradeOutcome> {
    const saved = await this.query<{ question_id: string }>(
      `INSERT INTO ask_record_grades (question_id, model, status, grade, graded_on)
       SELECT q.id, q.model, q.status, $2, (now() AT TIME ZONE 'Asia/Seoul')::date
       FROM ask_record_questions q WHERE q.id = $1 AND ${GRADABLE}
       ON CONFLICT (question_id) DO UPDATE
         SET grade = EXCLUDED.grade, graded_on = EXCLUDED.graded_on
       RETURNING question_id`,
      [id, grade],
    );
    if (saved.length > 0) return 'saved';
    return (await this.orm.exists({ where: { id } }))
      ? 'not_gradable'
      : 'not_found';
  }

  async totals(
    range: AskedRange,
    suggestions: readonly string[],
  ): Promise<GradingTotals> {
    const suggestion = isSuggestion('$3');
    const [row] = await this.query<GradingTotals>(
      `SELECT count(*)::int AS questions,
         count(*) FILTER (WHERE NOT ${suggestion})::int AS typed,
         count(*) FILTER (WHERE ${suggestion})::int AS suggestions,
         count(*) FILTER (WHERE ${FAILED} AND NOT ${suggestion})::int AS errors,
         count(*) FILTER (WHERE ${GRADABLE})::int AS gradable,
         count(*) FILTER (WHERE g.grade = 'CORRECT')::int AS correct,
         count(*) FILTER (WHERE g.grade = 'WRONG')::int AS wrong,
         count(*) FILTER (WHERE g.grade = 'UNSURE')::int AS unsure
       ${FROM} WHERE ${IN_RANGE}`,
      [range.from, range.to, suggestions],
    );
    return row;
  }

  modelGrades(): Promise<ModelGrades[]> {
    return this.query<ModelGrades>(
      `SELECT model,
         count(*) FILTER (WHERE grade = 'CORRECT')::int AS correct,
         count(*) FILTER (WHERE grade = 'WRONG')::int AS wrong,
         count(*) FILTER (WHERE grade = 'UNSURE')::int AS unsure
       FROM ask_record_grades GROUP BY model
       ORDER BY max(graded_on) DESC, model DESC`,
      [],
    );
  }

  private async query<T>(sql: string, params: unknown[]): Promise<T[]> {
    return await this.orm.query(sql, params);
  }
}

import type {
  Grade,
  GradingTotals,
  ModelGrades,
  QuestionCounts,
  QuestionFilter,
  QuestionItem,
  StoredQuestion,
} from '../grading';

export interface AskedRange {
  from: Date;
  to: Date;
}

export type GradeOutcome = 'saved' | 'not_found' | 'not_gradable';

/**
 * 채점할 질문 조회와 채점 저장. suggestions는 지금의 추천 질문 글이다. 오류로 끝난 질문은 model이
 * 비어 있어 글로만 추천 질문인지 알 수 있다.
 */
export interface QuestionGradingRepository {
  list(
    range: AskedRange,
    filter: QuestionFilter,
    suggestions: readonly string[],
    skip: number,
    limit: number,
  ): Promise<QuestionItem[]>;
  counts(range: AskedRange): Promise<QuestionCounts>;
  /** after보다 오래된 채점 전 질문, 없으면 가장 최근 채점 전 질문. after 자신은 뺀다. */
  nextUngraded(
    range: AskedRange,
    after: string | undefined,
  ): Promise<QuestionItem | null>;
  find(
    id: string,
    suggestions: readonly string[],
  ): Promise<StoredQuestion | null>;
  saveGrade(id: string, grade: Grade): Promise<GradeOutcome>;
  totals(
    range: AskedRange,
    suggestions: readonly string[],
  ): Promise<GradingTotals>;
  /** 기간과 상관없이 지금까지 채점한 것 전부. */
  modelGrades(): Promise<ModelGrades[]>;
}

export const QUESTION_GRADING_REPOSITORY = Symbol(
  'QUESTION_GRADING_REPOSITORY',
);

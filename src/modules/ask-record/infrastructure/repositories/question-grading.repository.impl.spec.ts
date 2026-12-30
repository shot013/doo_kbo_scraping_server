import type { Repository } from 'typeorm';
import type { AskRecordQuestionOrmEntity } from '../orm/ask-record-question.orm-entity';
import { QuestionGradingRepositoryImpl } from './question-grading.repository.impl';

const range = {
  from: new Date('2026-12-01T00:00:00Z'),
  to: new Date('2026-12-30T00:00:00Z'),
};
const GRADABLE =
  "(q.status IN ('ANSWERED', 'OUT_OF_SCOPE', 'NO_RECORD') AND q.model IS NOT NULL AND q.model <> 'suggestion')";
const row = {
  id: 'id-1',
  asked_at: range.from,
  question: '지어낸 질문이에요?',
  status: 'ANSWERED',
  suggestion: false,
  rating: 'GOOD',
  gradable: true,
  grade: null,
};
const item = {
  id: 'id-1',
  askedAt: range.from,
  question: '지어낸 질문이에요?',
  status: 'ANSWERED',
  suggestion: false,
  rating: 'GOOD',
  gradable: true,
  grade: null,
};

function setup(rows: unknown[] = [], exists = false) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const orm = {
    query: (sql: string, params: unknown[]) => {
      calls.push({ sql: sql.replace(/\s+/g, ' '), params });
      return Promise.resolve(rows);
    },
    exists: () => Promise.resolve(exists),
  } as unknown as Repository<AskRecordQuestionOrmEntity>;
  return { repository: new QuestionGradingRepositoryImpl(orm), calls };
}

describe('QuestionGradingRepositoryImpl', () => {
  it('lists without the install id and matches failed suggestions by text', async () => {
    const { repository, calls } = setup([row]);
    await expect(
      repository.list(range, 'all', ['추천?'], 20, 10),
    ).resolves.toEqual([item]);
    const [{ sql, params }] = calls;
    expect(sql).toContain(
      "(COALESCE(q.model, '') = 'suggestion' OR (q.model IS NULL AND q.question = ANY($3::text[]))) AS suggestion",
    );
    expect(sql).toContain(
      "CASE WHEN q.status IN ('ERROR', 'PENDING') THEN 'ERROR'",
    );
    expect(sql).not.toContain('install_id');
    expect(params).toEqual([range.from, range.to, ['추천?'], 20, 10]);
  });

  it('filters ungraded and wrong questions', async () => {
    const { repository, calls } = setup();
    await repository.list(range, 'ungraded', [], 0, 20);
    await repository.list(range, 'wrong', [], 0, 20);
    expect(calls[0].sql).toContain(`AND (${GRADABLE} AND g.grade IS NULL)`);
    expect(calls[1].sql).toContain("AND g.grade = 'WRONG'");
  });

  it('looks for the next ungraded question without the current one', async () => {
    const { repository, calls } = setup([row]);
    await expect(repository.nextUngraded(range, 'id-9')).resolves.toEqual(item);
    expect(calls[0].sql).toContain('q.id IS DISTINCT FROM $3::uuid');
    expect(calls[0].params[2]).toBe('id-9');
    const none = setup();
    await expect(
      none.repository.nextUngraded(range, undefined),
    ).resolves.toBeNull();
    expect(none.calls[0].params[2]).toBeNull();
  });

  it('finds one question with its sql', async () => {
    const { repository } = setup([
      { ...row, sql: 'SELECT 1', model: 'm', answer: null, row_count: 2 },
    ]);
    await expect(repository.find('id-1', [])).resolves.toEqual({
      ...item,
      sql: 'SELECT 1',
      model: 'm',
      answer: null,
      rowCount: 2,
    });
    await expect(setup().repository.find('id-1', [])).resolves.toBeNull();
  });

  it('saves only gradable questions and tells why it did not', async () => {
    const saved = setup([{ question_id: 'id-1' }]);
    await expect(saved.repository.saveGrade('id-1', 'WRONG')).resolves.toBe(
      'saved',
    );
    expect(saved.calls[0].sql).toContain(`WHERE q.id = $1 AND ${GRADABLE}`);
    await expect(
      setup([], true).repository.saveGrade('id-1', 'WRONG'),
    ).resolves.toBe('not_gradable');
    await expect(
      setup([], false).repository.saveGrade('id-1', 'WRONG'),
    ).resolves.toBe('not_found');
  });

  it('counts errors of typed questions only', async () => {
    const { repository, calls } = setup([{}]);
    await repository.totals(range, ['추천?']);
    expect(calls[0].sql).toMatch(
      /q\.status IN \('ERROR', 'PENDING'\) AND NOT \(COALESCE.*?::int AS errors/,
    );
  });
});

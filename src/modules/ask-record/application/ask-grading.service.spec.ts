import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { StoredQuestion } from '../domain/grading';
import { AskGradingService } from './ask-grading.service';

const ID = '11111111-1111-4111-8111-111111111111';
const range = {
  from: new Date('2026-12-01T00:00:00Z'),
  to: new Date('2026-12-30T00:00:00Z'),
};

function stored(overrides: Partial<StoredQuestion> = {}): StoredQuestion {
  return {
    id: ID,
    askedAt: new Date('2026-12-29T12:00:00Z'),
    question: '지어낸 질문이에요?',
    status: 'ANSWERED',
    suggestion: false,
    rating: null,
    gradable: true,
    grade: null,
    sql: 'SELECT name, height_cm FROM players',
    model: 'test-model',
    answer: '현재 명단 기준으로 찾은 기록이에요. 표를 확인해 주세요.',
    rowCount: 1,
    ...overrides,
  };
}

function setup(question: StoredQuestion | null = stored()) {
  const repository = {
    list: jest.fn().mockResolvedValue([]),
    counts: jest.fn().mockResolvedValue({ all: 45, ungraded: 21, wrong: 2 }),
    nextUngraded: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue(question),
    saveGrade: jest.fn().mockResolvedValue('saved'),
    totals: jest.fn().mockResolvedValue({ questions: 0 }),
    modelGrades: jest.fn().mockResolvedValue([]),
  };
  const recordQuery = {
    isConfigured: jest.fn().mockReturnValue(true),
    run: jest.fn().mockResolvedValue({
      fields: [
        { name: 'name', typeId: 1043 },
        { name: 'height_cm', typeId: 23 },
      ],
      rows: [['선수 A', '198']],
    }),
    listSeasons: jest.fn(),
  };
  const service = new AskGradingService(repository, recordQuery);
  return { service, repository, recordQuery };
}

describe('AskGradingService', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });
  afterEach(() => warn.mockRestore());

  it('pages by the count of the chosen filter', async () => {
    const { service, repository } = setup();
    const result = await service.questions(range, 'ungraded', {
      page: 2,
      limit: 20,
    });
    expect(result).toMatchObject({ total: 21, page: 2, totalPages: 2 });
    expect(repository.list).toHaveBeenCalledWith(
      range,
      'ungraded',
      expect.any(Array),
      20,
      20,
    );
  });

  it('reruns the stored sql and returns the table', async () => {
    const { service, recordQuery } = setup();
    const detail = await service.question(ID);
    expect(recordQuery.run).toHaveBeenCalledWith(
      'SELECT name, height_cm FROM players',
    );
    expect(detail).toMatchObject({
      basis: '현재 명단 기준',
      rowCountThen: 1,
      table: {
        status: 'OK',
        columns: [
          { label: '선수', type: 'text' },
          { label: '키(cm)', type: 'number' },
        ],
        rows: [['선수 A', 198]],
        rowCount: 1,
        hasMore: false,
      },
    });
    expect(detail).not.toHaveProperty('rowCount');
  });

  it('treats a zero count as no rows, like the app answer', async () => {
    const { service, recordQuery } = setup(
      stored({ status: 'NO_RECORD', answer: null, rowCount: null }),
    );
    recordQuery.run.mockResolvedValue({
      fields: [{ name: 'count', typeId: 20 }],
      rows: [['0']],
    });
    const detail = await service.question(ID);
    expect(detail.rowCountThen).toBe(0);
    expect(detail.table).toMatchObject({ status: 'OK', rowCount: 0, rows: [] });
  });

  it('keeps the rest when the rerun fails and logs no sql text', async () => {
    const { service, recordQuery } = setup();
    recordQuery.run.mockRejectedValue(
      Object.assign(new Error('비밀 문장'), { code: '57014' }),
    );
    const detail = await service.question(ID);
    expect(detail.table).toEqual({ status: 'FAILED' });
    expect(detail.sql).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(`ask-record ${ID} rerun failed: 57014`);
  });

  it('does not run stored sql that the guard rejects', async () => {
    const { service, recordQuery } = setup(
      stored({ sql: 'SELECT * FROM ask_record_questions' }),
    );
    expect((await service.question(ID)).table).toEqual({ status: 'FAILED' });
    expect(recordQuery.run).not.toHaveBeenCalled();
  });

  it('fails the rerun when the read-only account is not set up', async () => {
    const { service, recordQuery } = setup();
    recordQuery.isConfigured.mockReturnValue(false);
    expect((await service.question(ID)).table).toEqual({ status: 'FAILED' });
    expect(recordQuery.run).not.toHaveBeenCalled();
  });

  it('gives a failed question its sql without a table', async () => {
    const { service, recordQuery } = setup(
      stored({ status: 'ERROR', gradable: false, answer: null }),
    );
    const detail = await service.question(ID);
    expect(detail.table).toBeNull();
    expect(detail.sql).not.toBeNull();
    expect(recordQuery.run).not.toHaveBeenCalled();
  });

  it('answers 404 for a deleted question', async () => {
    const { service, repository } = setup(null);
    await expect(service.question(ID)).rejects.toThrow(NotFoundException);
    repository.saveGrade.mockResolvedValue('not_found');
    await expect(service.grade(ID, { grade: 'CORRECT' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('saves a grade and refuses bad values and ungradable questions', async () => {
    const { service, repository } = setup();
    await expect(service.grade(ID, { grade: 'UNSURE' })).resolves.toEqual({
      id: ID,
      grade: 'UNSURE',
    });
    await expect(service.grade(ID, { grade: 'X' })).rejects.toThrow(
      BadRequestException,
    );
    expect(repository.saveGrade).toHaveBeenCalledTimes(1);
    repository.saveGrade.mockResolvedValue('not_gradable');
    await expect(service.grade(ID, { grade: 'WRONG' })).rejects.toThrow(
      ConflictException,
    );
  });
});

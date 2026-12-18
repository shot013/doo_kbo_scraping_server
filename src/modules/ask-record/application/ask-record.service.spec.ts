import type { AnswerCache } from '../domain/ports/answer-cache.port';
import type { AnswerWriter } from '../domain/ports/answer-writer.port';
import type { RecordQuery } from '../domain/ports/record-query.port';
import type {
  LlmCompletion,
  SqlModelClient,
} from '../domain/ports/sql-model.port';
import type {
  QuestionLogRepository,
  QuestionLogResult,
} from '../domain/repositories/question-log.repository';
import type { ResultTable } from '../domain/ask-record';
import type { RawResult } from '../domain/result-table';
import { ConfigService } from '@nestjs/config';
import { buildSqlSystemPrompt } from '../domain/sql-prompt';
import {
  AskRecordService,
  GLOBAL_DAILY_LIMIT_KEY,
  INSTALL_DAILY_LIMIT_KEY,
  readLimit,
  REPAIR_DEADLINE_MS,
} from './ask-record.service';

const INSTALL_DAILY_LIMIT = 20;
const GLOBAL_DAILY_LIMIT = 500;

const INSTALL = '6f1c2b8e-3d4a-4b5c-8d9e-0f1a2b3c4d5e';
const NOW = new Date('2026-12-16T03:00:00Z'); // 12:00 KST
const HR_SQL =
  "SELECT player_name, home_runs FROM season_batting_stats WHERE season_year = 2026 AND player_name = '오스틴'";
const HR_RESULT: RawResult = {
  fields: [
    { name: 'player_name', typeId: 1043 },
    { name: 'home_runs', typeId: 21 },
  ],
  rows: [['오스틴', '41']],
};

function model(
  name: string,
  reply: string | Error,
  configured = true,
): SqlModelClient & { complete: jest.Mock } {
  return {
    name,
    timeoutMs: 1000,
    isConfigured: () => configured,
    complete: jest.fn((): Promise<LlmCompletion> =>
      reply instanceof Error
        ? Promise.reject(reply)
        : Promise.resolve({
            text: reply,
            inputTokens: 10,
            outputTokens: 5,
            costUsd: 0.001,
          }),
    ),
  };
}

function setup(options: {
  models: SqlModelClient[];
  result?: RawResult | Error;
  counts?: { install: number; global: number };
  answer?: string | Error;
  queryConfigured?: boolean;
  seasons?: number[] | Error;
  limits?: { install?: number; global?: number };
}) {
  const completed: QuestionLogResult[] = [];
  const create = jest.fn().mockResolvedValue('answer-1');
  const log: jest.Mocked<QuestionLogRepository> = {
    create,
    complete: jest.fn((_id: string, result: QuestionLogResult) => {
      completed.push(result);
      return Promise.resolve();
    }),
    countSince: jest.fn((_since: Date, installId?: string) =>
      Promise.resolve(
        installId
          ? (options.counts?.install ?? 0)
          : (options.counts?.global ?? 0),
      ),
    ),
    rate: jest.fn(),
    deleteBefore: jest.fn(),
  };
  const run = jest.fn<Promise<RawResult>, [string]>(() =>
    options.result instanceof Error
      ? Promise.reject(options.result)
      : Promise.resolve(options.result ?? HR_RESULT),
  );
  const query: jest.Mocked<RecordQuery> = {
    isConfigured: jest.fn(() => options.queryConfigured ?? true),
    run,
    listSeasons: jest.fn(() =>
      options.seasons instanceof Error
        ? Promise.reject(options.seasons)
        : Promise.resolve(options.seasons ?? [2026]),
    ),
  };
  const write = jest.fn<
    Promise<{ text: string; costUsd: number }>,
    [string, string, ResultTable]
  >(() =>
    options.answer instanceof Error
      ? Promise.reject(options.answer)
      : Promise.resolve({
          text: options.answer ?? '오스틴은 41개를 쳤어요.',
          costUsd: 0.0005,
        }),
  );
  const writer: jest.Mocked<AnswerWriter> = {
    isConfigured: jest.fn(() => true),
    write,
  };
  const store = new Map<string, unknown>();
  const cache: AnswerCache = {
    get: <T>(key: string) => Promise.resolve(store.get(key) as T | undefined),
    set: (key: string, value: unknown) => {
      store.set(key, value);
      return Promise.resolve();
    },
  };
  const service = new AskRecordService(
    log,
    options.models,
    writer,
    query,
    cache,
    new ConfigService({
      [INSTALL_DAILY_LIMIT_KEY]: String(options.limits?.install ?? 0),
      [GLOBAL_DAILY_LIMIT_KEY]: String(options.limits?.global ?? 0),
    }),
  );
  return { service, log, create, run, write, completed };
}

describe('AskRecordService', () => {
  it('gives the season range for the suggestions screen', async () => {
    const { service } = setup({ models: [model('haiku', 'x')] });
    await expect(service.seasonRange()).resolves.toBe('2026 시즌');
  });

  it('gives no season range when the season lookup fails', async () => {
    const { service } = setup({
      models: [model('haiku', 'x')],
      seasons: new Error('db down'),
    });
    await expect(service.seasonRange()).resolves.toBeNull();
  });

  it('falls back to the base season when no season is stored', async () => {
    const { service } = setup({
      models: [model('haiku', 'OUT_OF_SCOPE')],
      seasons: [],
    });
    const outcome = await service.ask(INSTALL, '내일 날씨 어때?', NOW);
    expect(outcome).toMatchObject({
      kind: 'answer',
      body: { status: 'OUT_OF_SCOPE', seasonRange: '2026 시즌' },
    });
  });

  it('gives no season range without the read-only account', async () => {
    const { service } = setup({
      models: [model('haiku', 'x')],
      queryConfigured: false,
    });
    await expect(service.seasonRange()).resolves.toBeNull();
  });
  it('does not count or limit when no daily limit is set', async () => {
    const { service, log } = setup({
      models: [model('haiku', 'OUT_OF_SCOPE')],
      counts: { install: 1000, global: 100000 },
    });
    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toMatchObject({
      kind: 'answer',
    });
    expect(log.countSince.mock.calls).toHaveLength(0);
  });

  it('counts only everyone when just the global limit is set', async () => {
    const { service, log } = setup({
      models: [model('haiku', 'OUT_OF_SCOPE')],
      counts: { install: 1000, global: 0 },
      limits: { global: GLOBAL_DAILY_LIMIT },
    });
    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toMatchObject({
      kind: 'answer',
    });
    expect(log.countSince.mock.calls).toHaveLength(1);
    expect(log.countSince.mock.calls[0][1]).toBeUndefined();
  });

  it('limits an install after 20 questions today (KST)', async () => {
    const { service, log, create } = setup({
      models: [model('haiku', 'x')],
      counts: { install: INSTALL_DAILY_LIMIT, global: 0 },
      limits: { install: INSTALL_DAILY_LIMIT, global: GLOBAL_DAILY_LIMIT },
    });
    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toEqual({
      kind: 'limited',
      limit: 'INSTALL_DAILY',
      retryAfterSeconds: 12 * 60 * 60,
    });
    expect(log.countSince.mock.calls[0][0].toISOString()).toBe(
      '2026-12-15T15:00:00.000Z',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('limits everyone after 500 questions today', async () => {
    const { service } = setup({
      models: [model('haiku', 'x')],
      counts: { install: 0, global: GLOBAL_DAILY_LIMIT },
      limits: { install: INSTALL_DAILY_LIMIT, global: GLOBAL_DAILY_LIMIT },
    });
    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toMatchObject({
      kind: 'limited',
      limit: 'GLOBAL_DAILY',
    });
  });

  it('refuses without a configured model or read-only account', async () => {
    const off = setup({ models: [model('haiku', 'x', false)] });
    await expect(off.service.ask(INSTALL, '질문', NOW)).resolves.toEqual({
      kind: 'error',
    });
    const noDb = setup({
      models: [model('haiku', 'x')],
      queryConfigured: false,
    });
    await expect(noDb.service.ask(INSTALL, '질문', NOW)).resolves.toEqual({
      kind: 'error',
    });
    expect(off.create).not.toHaveBeenCalled();
  });

  it('falls through a silent local model and answers with the next one', async () => {
    const local = model('local', new Error('timeout'));
    const haiku = model('haiku', `\`\`\`sql\n${HR_SQL}\n\`\`\``);
    const { service, completed, run } = setup({ models: [local, haiku] });

    const outcome = await service.ask(INSTALL, '오스틴 홈런 몇 개야?', NOW);

    expect(outcome).toEqual({
      kind: 'answer',
      body: {
        status: 'ANSWERED',
        answerId: 'answer-1',
        question: '오스틴 홈런 몇 개야?',
        answer: '오스틴은 41개를 쳤어요.',
        basis: '2026 정규시즌 기준',
        columns: [
          { label: '선수', type: 'text' },
          { label: '홈런', type: 'number' },
        ],
        rows: [['오스틴', 41]],
        hasMore: false,
        seasonRange: '2026 시즌',
      },
    });
    expect(run).toHaveBeenCalledWith(HR_SQL);
    expect(completed[0]).toMatchObject({
      status: 'ANSWERED',
      model: 'haiku',
      attempts: 2,
      rowCount: 1,
      cached: false,
      costUsd: 0.0015,
    });
  });

  it('adds the missing name column before running the model sql', async () => {
    const haiku = model(
      'haiku',
      "```sql\nSELECT home_runs FROM season_batting_stats WHERE season_year = 2026 AND player_name = '오스틴'\n```",
    );
    const { service, run } = setup({ models: [haiku] });

    await service.ask(INSTALL, '오스틴 홈런 몇 개야?', NOW);

    expect(run).toHaveBeenCalledWith(
      "SELECT player_name, team_name, home_runs FROM season_batting_stats WHERE season_year = 2026 AND player_name = '오스틴'",
    );
  });

  it('adds the qualified filter to a rate leaderboard before running it', async () => {
    const haiku = model(
      'haiku',
      '```sql\nSELECT player_name, era FROM season_pitching_stats WHERE season_year = 2026 ORDER BY era LIMIT 5\n```',
    );
    const { service, run } = setup({ models: [haiku] });

    await service.ask(INSTALL, '평균자책점 낮은 투수 5명', NOW);

    expect(run).toHaveBeenCalledWith(
      'SELECT player_name, era FROM season_pitching_stats WHERE qualified = true AND (season_year = 2026) ORDER BY era LIMIT 5',
    );
  });

  it('answers a suggested question with its fixed sql without the model', async () => {
    const local = model('local', 'SELECT 1');
    const { service, run, completed } = setup({ models: [local] });

    await service.ask(INSTALL, ' 정규시즌  순위 알려줘', NOW);

    expect(run).toHaveBeenCalledWith(
      'SELECT team_name, win_rate, games_played, wins, losses, draws, games_behind FROM standings WHERE season_year = 2026 ORDER BY win_rate DESC, wins DESC LIMIT 10',
    );
    expect(local.complete).not.toHaveBeenCalled();
    expect(completed[0]).toMatchObject({ model: 'suggestion', attempts: 0 });
  });

  it('gives the next model one more try after a bad output', async () => {
    const haiku = model('haiku', 'SELECT * FROM app_events');
    const sonnet = model('sonnet', HR_SQL);
    const { service, completed } = setup({ models: [haiku, sonnet] });
    const outcome = await service.ask(INSTALL, '질문', NOW);
    expect(outcome.kind).toBe('answer');
    expect(completed[0]).toMatchObject({ model: 'sonnet', attempts: 2 });
  });

  it('asks the last model once more with the error and answers', async () => {
    const BAD_SQL =
      "SELECT team_name FROM standings WHERE season_year = 2026 AND series = 'REGULAR'";
    const local = model('local', BAD_SQL);
    local.complete
      .mockResolvedValueOnce({
        text: BAD_SQL,
        inputTokens: 10,
        outputTokens: 5,
        costUsd: 0,
      })
      .mockResolvedValueOnce({
        text: HR_SQL,
        inputTokens: 10,
        outputTokens: 5,
        costUsd: 0,
      });
    const { service, completed, run } = setup({ models: [local] });
    run.mockRejectedValueOnce(new Error('column "series" does not exist'));

    const outcome = await service.ask(INSTALL, '질문', NOW);

    expect(outcome.kind).toBe('answer');
    expect(local.complete).toHaveBeenCalledTimes(2);
    expect(local.complete).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      '질문',
      {
        previous: BAD_SQL,
        error: 'sql column "series" does not exist',
      },
    );
    expect(completed[0]).toMatchObject({
      status: 'ANSWERED',
      model: 'local',
      attempts: 2,
      sql: HR_SQL,
    });
  });

  it('gives up after the repaired answer also fails', async () => {
    const local = model('local', 'SELECT * FROM app_events');
    const { service, completed } = setup({ models: [local] });

    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toEqual({
      kind: 'error',
    });
    expect(local.complete).toHaveBeenCalledTimes(2);
    expect(completed[0]).toMatchObject({ status: 'ERROR', attempts: 2 });
  });

  it('does not ask again once the repair deadline has passed', async () => {
    const local = model('local', 'SELECT * FROM app_events');
    const { service, completed } = setup({ models: [local] });
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValueOnce(0).mockReturnValueOnce(0);
    now.mockReturnValue(REPAIR_DEADLINE_MS);

    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toEqual({
      kind: 'error',
    });
    now.mockRestore();
    expect(local.complete).toHaveBeenCalledTimes(1);
    expect(completed[0]).toMatchObject({ status: 'ERROR', attempts: 1 });
  });

  it('stops after two bad outputs and records the error', async () => {
    const local = model('local', 'SELECT * FROM app_events');
    const haiku = model('haiku', HR_SQL);
    const sonnet = model('sonnet', HR_SQL);
    const { service, completed } = setup({
      models: [local, haiku, sonnet],
      result: new Error('canceling statement due to statement timeout'),
    });
    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toEqual({
      kind: 'error',
    });
    expect(sonnet.complete).not.toHaveBeenCalled();
    expect(completed[0]).toMatchObject({
      status: 'ERROR',
      attempts: 2,
      sql: HR_SQL,
    });
    expect(completed[0].error).toContain('statement timeout');
  });

  it('returns OUT_OF_SCOPE without running sql', async () => {
    const { service, run } = setup({
      models: [model('haiku', 'OUT_OF_SCOPE')],
    });
    const outcome = await service.ask(INSTALL, '내일 날씨', NOW);
    expect(outcome).toMatchObject({
      kind: 'answer',
      body: { status: 'OUT_OF_SCOPE', answer: null, rows: null },
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('returns NO_RECORD for an empty result', async () => {
    const { service, write } = setup({
      models: [model('haiku', HR_SQL)],
      result: { fields: HR_RESULT.fields, rows: [] },
    });
    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toMatchObject({
      body: { status: 'NO_RECORD' },
    });
    expect(write).not.toHaveBeenCalled();
  });

  it('serves a repeated question from the cache but still logs it', async () => {
    const haiku = model('haiku', HR_SQL);
    const { service, create, completed } = setup({ models: [haiku] });
    await service.ask(INSTALL, '질문', NOW);
    const second = await service.ask(INSTALL, '질문', NOW);
    expect(haiku.complete).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(2);
    expect(second).toMatchObject({ body: { status: 'ANSWERED' } });
    expect(completed[1]).toMatchObject({ cached: true, costUsd: 0 });
  });

  it('uses a plain sentence when the answer writer fails', async () => {
    const { service } = setup({
      models: [model('haiku', HR_SQL)],
      answer: new Error('anthropic 529'),
    });
    await expect(service.ask(INSTALL, '질문', NOW)).resolves.toMatchObject({
      body: {
        answer: '2026 정규시즌 기준으로 찾은 기록이에요. 표를 확인해 주세요.',
      },
    });
  });

  describe('AskRecordService.warmUpModels', () => {
    function warmable(name: string, configured = true) {
      const warmUp = jest.fn<Promise<void>, [string]>(() => Promise.resolve());
      return { ...model(name, 'x', configured), warmUp };
    }

    it('질문 때와 같은 지시문을 미리 읽힐 수 있는 모델에만 보낸다', async () => {
      const local = warmable('local');
      const haiku = model('haiku', 'x');
      const { service } = setup({
        models: [local, haiku],
        seasons: [2025, 2026],
      });

      await expect(service.warmUpModels(NOW)).resolves.toBe(1);
      expect(local.warmUp).toHaveBeenCalledWith(
        buildSqlSystemPrompt(2026, [2025, 2026]),
      );
      expect(local.complete).not.toHaveBeenCalled();
    });

    it('질문에 실제로 보내는 지시문과 같다', async () => {
      const local = warmable('local');
      const { service } = setup({ models: [local], seasons: [2025, 2026] });

      await service.warmUpModels(NOW);
      await service.ask(INSTALL, '홈런 1위 누구야?', NOW);

      const calls = local.complete.mock.calls as [string, string][];
      expect(calls[0][0]).toBe(local.warmUp.mock.calls[0][0]);
    });

    it('설정된 로컬 모델이나 읽기 전용 계정이 없으면 아무것도 보내지 않는다', async () => {
      const off = warmable('local', false);
      const unused = setup({ models: [off] });
      await expect(unused.service.warmUpModels(NOW)).resolves.toBe(0);
      expect(off.warmUp).not.toHaveBeenCalled();

      const on = warmable('local');
      const noQuery = setup({ models: [on], queryConfigured: false });
      await expect(noQuery.service.warmUpModels(NOW)).resolves.toBe(0);
      expect(on.warmUp).not.toHaveBeenCalled();
    });

    it('미리 읽히기가 실패하면 던진다', async () => {
      const local = warmable('local');
      local.warmUp.mockRejectedValueOnce(new Error('fetch failed'));
      const { service } = setup({ models: [local] });
      await expect(service.warmUpModels(NOW)).rejects.toThrow('fetch failed');
    });
  });
});

describe('readLimit', () => {
  it('treats empty, zero, negative and non-integers as no limit', () => {
    const config = new ConfigService({
      A: '20',
      B: '',
      C: '0',
      D: '-1',
      E: 'x',
    });
    expect(
      ['A', 'B', 'C', 'D', 'E', 'F'].map((k) => readLimit(config, k)),
    ).toEqual([20, 0, 0, 0, 0, 0]);
  });
});

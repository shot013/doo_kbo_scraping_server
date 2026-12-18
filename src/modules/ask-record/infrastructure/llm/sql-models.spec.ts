import { ConfigService } from '@nestjs/config';
import {
  LOCAL_KEEP_ALIVE,
  LOCAL_SQL_SOLO_TIMEOUT_MS,
  LOCAL_SQL_TIMEOUT_MS,
  LocalSqlModel,
} from './sql-models';
import { buildRepairRequest } from '../../domain/sql-prompt';

describe('LocalSqlModel.timeoutMs', () => {
  it('Claude 키가 있으면 3초 뒤 다음 모델로 넘긴다', () => {
    const model = new LocalSqlModel(
      new ConfigService({ ANTHROPIC_API_KEY: 'key' }),
    );
    expect(model.timeoutMs).toBe(LOCAL_SQL_TIMEOUT_MS);
  });

  it('Claude 키가 없으면 로컬 모델만 쓰므로 더 기다린다', () => {
    const model = new LocalSqlModel(new ConfigService({}));
    expect(model.timeoutMs).toBe(LOCAL_SQL_SOLO_TIMEOUT_MS);
  });
});

describe('LocalSqlModel.complete', () => {
  const config = new ConfigService({
    LOCAL_SQL_MODEL_URL: 'http://host.docker.internal:11434',
    LOCAL_SQL_MODEL_NAME: 'qwen2.5-coder:7b',
  });

  function mockFetch(): jest.SpyInstance {
    return jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ message: { content: 'OUT_OF_SCOPE' } })),
      );
  }

  afterEach(() => jest.restoreAllMocks());

  function sentMessages(fetchMock: jest.SpyInstance): unknown {
    const calls = fetchMock.mock.calls as [string, { body: string }][];
    const init = calls[0][1];
    return (JSON.parse(init.body) as { messages: unknown }).messages;
  }

  it('보통은 지시문과 질문만 보낸다', async () => {
    const fetchMock = mockFetch();
    await new LocalSqlModel(config).complete('system', '질문');

    expect(sentMessages(fetchMock)).toEqual([
      { role: 'system', content: 'system' },
      { role: 'user', content: '질문' },
    ]);
  });

  it('고쳐 달라고 할 때는 직전 답과 오류를 대화로 이어 보낸다', async () => {
    const fetchMock = mockFetch();
    await new LocalSqlModel(config).complete('system', '질문', {
      previous: 'SELECT 1',
      error: 'sql boom',
    });

    expect(sentMessages(fetchMock)).toEqual([
      { role: 'system', content: 'system' },
      { role: 'user', content: '질문' },
      { role: 'assistant', content: 'SELECT 1' },
      { role: 'user', content: buildRepairRequest('sql boom', 'SELECT 1') },
    ]);
  });
});

describe('LocalSqlModel.warmUp', () => {
  afterEach(() => jest.restoreAllMocks());

  it('모델 이름만 보내 내리지 않고 올려 두게 한다', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}'));
    await new LocalSqlModel(
      new ConfigService({
        LOCAL_SQL_MODEL_URL: 'http://host.docker.internal:11434/',
        LOCAL_SQL_MODEL_NAME: 'qwen2.5-coder:7b',
      }),
    ).warmUp();

    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(url).toBe('http://host.docker.internal:11434/api/generate');
    expect(JSON.parse(init.body)).toEqual({
      model: 'qwen2.5-coder:7b',
      keep_alive: LOCAL_KEEP_ALIVE,
    });
  });

  it('Ollama가 오류를 돌려주면 던진다', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('no', { status: 500 }));
    await expect(
      new LocalSqlModel(
        new ConfigService({
          LOCAL_SQL_MODEL_URL: 'http://x',
          LOCAL_SQL_MODEL_NAME: 'm',
        }),
      ).warmUp(),
    ).rejects.toThrow('local model 500');
  });
});

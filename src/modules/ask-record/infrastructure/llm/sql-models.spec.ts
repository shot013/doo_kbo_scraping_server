import { ConfigService } from '@nestjs/config';
import {
  LOCAL_SQL_SOLO_TIMEOUT_MS,
  LOCAL_SQL_TIMEOUT_MS,
  LocalSqlModel,
} from './sql-models';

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

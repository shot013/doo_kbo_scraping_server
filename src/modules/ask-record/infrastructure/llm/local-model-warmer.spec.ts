import { Logger } from '@nestjs/common';
import { LocalModelWarmer } from './local-model-warmer';
import type { LocalSqlModel } from './sql-models';

function setup(configured: boolean, warmUp: jest.Mock) {
  const local = {
    isConfigured: () => configured,
    warmUp,
  } as unknown as LocalSqlModel;
  return new LocalModelWarmer(local);
}

describe('LocalModelWarmer', () => {
  afterEach(() => jest.restoreAllMocks());

  it('모델이 설정되지 않았으면 부르지 않는다', async () => {
    const warmUp = jest.fn();
    await setup(false, warmUp).warm();
    expect(warmUp).not.toHaveBeenCalled();
  });

  it('실패 경고는 상태가 바뀔 때만 남긴다', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warmUp = jest
      .fn()
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);
    const warmer = setup(true, warmUp);

    for (let i = 0; i < 4; i += 1) await warmer.warm();

    expect(warmUp).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
  });
});

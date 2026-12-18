import { Logger } from '@nestjs/common';
import type { AskRecordService } from './ask-record.service';
import { LocalModelWarmer } from './local-model-warmer';

function setup(warmUpModels: jest.Mock) {
  return new LocalModelWarmer({
    warmUpModels,
  } as unknown as AskRecordService);
}

describe('LocalModelWarmer', () => {
  afterEach(() => jest.restoreAllMocks());

  it('미리 읽힐 모델이 없으면 로그를 남기지 않는다', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warmUpModels = jest.fn().mockResolvedValue(0);
    await setup(warmUpModels).warm();
    expect(warmUpModels).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
  });

  it('실패 경고는 상태가 바뀔 때만 남긴다', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warmUpModels = jest
      .fn()
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);
    const warmer = setup(warmUpModels);

    for (let i = 0; i < 4; i += 1) await warmer.warm();

    expect(warmUpModels).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
  });
});

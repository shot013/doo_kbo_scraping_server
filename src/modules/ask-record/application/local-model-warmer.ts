import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { AskRecordService } from './ask-record.service';

/** 맥북이 다시 켜지거나 Ollama가 재시작해도 첫 질문 전에 모델이 올라와 있게 하는 간격. */
export const LOCAL_WARM_UP_INTERVAL_MS = 5 * 60 * 1000;

/**
 * 로컬 SQL 모델에 서버 시작 때와 5분마다 질문 때와 같은 지시문을 미리 읽혀 둔다. 모델이 내려갔거나
 * 지시문을 다시 읽어야 하면 첫 질문이 15초를 넘겨 503이 났다(2026-12-17, 2026-12-18).
 * 실패는 상태가 바뀔 때만 로그를 남긴다(맥북이 꺼져 있으면 5분마다 같은 경고가 쌓이므로).
 */
@Injectable()
export class LocalModelWarmer implements OnApplicationBootstrap {
  private readonly logger = new Logger(LocalModelWarmer.name);
  private lastOk: boolean | null = null;

  constructor(private readonly service: AskRecordService) {}

  onApplicationBootstrap(): void {
    void this.warm();
  }

  @Interval(LOCAL_WARM_UP_INTERVAL_MS)
  async warm(): Promise<void> {
    try {
      if ((await this.service.warmUpModels()) === 0) return;
      if (this.lastOk !== true) this.logger.log('local sql model is loaded');
      this.lastOk = true;
    } catch (error) {
      if (this.lastOk !== false) {
        this.logger.warn(
          `local sql model warm-up failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      this.lastOk = false;
    }
  }
}

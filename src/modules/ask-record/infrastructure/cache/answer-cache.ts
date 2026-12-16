import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import type { AnswerCache } from '../../domain/ports/answer-cache.port';

/** 앱 전체가 쓰는 메모리 캐시(app.module CacheModule)에 담는다. */
@Injectable()
export class MemoryAnswerCache implements AnswerCache {
  constructor(@Inject(CACHE_MANAGER) private readonly cache: Cache) {}

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.cache.get<T>(key)) ?? undefined;
  }

  async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
    await this.cache.set(key, value, ttlMs);
  }
}

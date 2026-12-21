import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { MAX_RESULT_ROWS } from '../../domain/ask-record';
import type { RecordQuery } from '../../domain/ports/record-query.port';
import type { RawResult } from '../../domain/result-table';

export const STATEMENT_TIMEOUT_MS = 2000;
const SEASONS_TTL_MS = 10 * 60 * 1000;

interface PgField {
  name: string;
  dataTypeID: number;
}

/** pg 드라이버의 PoolClient 중 여기서 쓰는 부분. */
interface PgClient {
  query(config: {
    text: string;
    rowMode?: 'array';
    types?: { getTypeParser: () => (value: string) => string };
  }): Promise<{ fields: PgField[]; rows: unknown[][] }>;
}

const RAW_TYPES = { getTypeParser: () => (value: string) => value };

/**
 * 모델이 쓴 SQL은 서버 기본 계정이 아니라 읽기 전용 계정(ask_record_reader, 허용 표 SELECT 권한만)으로
 * 따로 연결해 실행한다. 비밀번호는 운영 서버 .env의 ASK_RECORD_DB_PASSWORD(Admin Setup이 만듦).
 */
@Injectable()
export class RecordQueryRunner implements RecordQuery, OnModuleDestroy {
  private readonly logger = new Logger(RecordQueryRunner.name);
  private dataSource: Promise<DataSource> | null = null;
  private seasons: { values: number[]; at: number } | null = null;

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.config.get<string>('ASK_RECORD_DB_PASSWORD'));
  }

  async run(sql: string): Promise<RawResult> {
    const wrapped = `SELECT * FROM (${sql}) AS ask_record_result LIMIT ${MAX_RESULT_ROWS + 1}`;
    return this.inReadOnly(async (client) => {
      const result = await client.query({
        text: wrapped,
        rowMode: 'array',
        types: RAW_TYPES,
      });
      return {
        fields: result.fields.map((f) => ({
          name: f.name,
          typeId: f.dataTypeID,
        })),
        rows: result.rows.map((row) =>
          row.map((v) =>
            v === null || typeof v === 'string' ? v : JSON.stringify(v),
          ),
        ),
      };
    });
  }

  async listSeasons(): Promise<number[]> {
    if (this.seasons && Date.now() - this.seasons.at < SEASONS_TTL_MS) {
      return this.seasons.values;
    }
    const values = await this.inReadOnly(async (client) => {
      const result = await client.query({
        text: 'SELECT DISTINCT season_year FROM standings ORDER BY season_year',
        rowMode: 'array',
        types: RAW_TYPES,
      });
      return result.rows.map((row) => Number(row[0]));
    });
    this.seasons = { values, at: Date.now() };
    return values;
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.dataSource) return;
    const dataSource = await this.dataSource.catch(() => null);
    if (dataSource?.isInitialized) await dataSource.destroy();
  }

  private async inReadOnly<T>(
    work: (client: PgClient) => Promise<T>,
  ): Promise<T> {
    const dataSource = await this.getDataSource();
    const runner = dataSource.createQueryRunner();
    try {
      const client = (await runner.connect()) as PgClient;
      await client.query({ text: 'BEGIN READ ONLY' });
      try {
        await client.query({
          text: `SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`,
        });
        // players·player_moves는 ask_record 스키마의 뷰다(마이그레이션 1789700000000). 역할에도
        // 걸어 두었지만 ASK_RECORD_DB_USERNAME으로 다른 계정을 써도 같은 표를 읽게 여기서도 건다.
        await client.query({
          text: 'SET LOCAL search_path = ask_record, public',
        });
        return await work(client);
      } finally {
        await client.query({ text: 'ROLLBACK' });
      }
    } finally {
      await runner.release();
    }
  }

  private getDataSource(): Promise<DataSource> {
    if (!this.dataSource) {
      this.dataSource = this.createDataSource().catch((error: unknown) => {
        this.dataSource = null;
        throw error;
      });
    }
    return this.dataSource;
  }

  private async createDataSource(): Promise<DataSource> {
    const dataSource = new DataSource({
      type: 'postgres',
      host: this.config.get<string>('DB_HOST', 'localhost'),
      port: this.config.get<number>('DB_PORT', 5432),
      username: this.config.get<string>(
        'ASK_RECORD_DB_USERNAME',
        'ask_record_reader',
      ),
      password: this.config.get<string>('ASK_RECORD_DB_PASSWORD'),
      database: this.config.get<string>('DB_DATABASE', 'doo_kbo'),
      entities: [],
      extra: { max: 2 },
    });
    await dataSource.initialize();
    this.logger.log('ask-record read-only connection ready');
    return dataSource;
  }
}

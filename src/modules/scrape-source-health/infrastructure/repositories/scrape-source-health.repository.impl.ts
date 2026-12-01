import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ScrapeSourceHealth,
  ScrapeStatus,
} from '../../domain/entities/scrape-source-health.entity';
import {
  LogScrapeAttemptInput,
  ScrapeFailureQuery,
  ScrapeRange,
  ScrapeSourceHealthFilter,
  ScrapeSourceHealthRepository,
  ScrapeSourceLatest,
  ScrapeSourceSummary,
  ScrapeTimeseriesRow,
} from '../../domain/repositories/scrape-source-health.repository';
import { ScrapeSourceHealthOrmEntity } from '../orm/scrape-source-health.orm-entity';

type Row = Record<string, string | number | Date | null>;

@Injectable()
export class ScrapeSourceHealthRepositoryImpl implements ScrapeSourceHealthRepository {
  constructor(
    @InjectRepository(ScrapeSourceHealthOrmEntity)
    private readonly ormRepository: Repository<ScrapeSourceHealthOrmEntity>,
  ) {}

  async log(entry: LogScrapeAttemptInput): Promise<ScrapeSourceHealth> {
    const saved = await this.ormRepository.save(
      Object.assign(new ScrapeSourceHealthOrmEntity(), entry),
    );
    return this.toDomain(saved);
  }

  async findAll(
    filter: ScrapeSourceHealthFilter = {},
  ): Promise<ScrapeSourceHealth[]> {
    const where: Record<string, unknown> = {};
    if (filter.sourceName !== undefined) where.sourceName = filter.sourceName;
    if (filter.status !== undefined) where.status = filter.status;

    const rows = await this.ormRepository.find({
      where,
      order: { scrapedAt: 'DESC' },
      take: filter.limit ?? 100,
    });
    return rows.map((row) => this.toDomain(row));
  }

  async summarizeBySource(range: ScrapeRange): Promise<ScrapeSourceSummary[]> {
    const rows: Row[] = await this.ormRepository.query(
      `SELECT s.source_name,
              COUNT(*) AS run_count,
              COUNT(*) FILTER (WHERE s.status = 'SUCCESS') AS success_count,
              COUNT(*) FILTER (WHERE s.status = 'FAILURE') AS failure_count,
              AVG(s.duration_ms) AS avg_ms,
              MAX(s.duration_ms) AS max_ms,
              COALESCE(SUM(s.items_scraped), 0) AS items_scraped,
              MAX(s.scraped_at) AS last_run_at,
              (SELECT l.status FROM scrape_source_health l
                WHERE l.source_name = s.source_name
                  AND l.scraped_at >= $1 AND l.scraped_at < $2
                ORDER BY l.scraped_at DESC, l.id DESC LIMIT 1) AS last_status
       FROM scrape_source_health s
       WHERE s.scraped_at >= $1 AND s.scraped_at < $2
       GROUP BY s.source_name
       ORDER BY s.source_name`,
      [range.from, range.to],
    );
    return rows.map((row) => ({
      sourceName: String(row.source_name),
      runCount: Number(row.run_count),
      successCount: Number(row.success_count),
      failureCount: Number(row.failure_count),
      avgMs: row.avg_ms === null ? null : Math.round(Number(row.avg_ms)),
      maxMs: row.max_ms === null ? null : Number(row.max_ms),
      itemsScraped: Number(row.items_scraped),
      lastRunAt: row.last_run_at === null ? null : new Date(row.last_run_at),
      lastStatus: (row.last_status as ScrapeStatus | null) ?? null,
    }));
  }

  async timeseries(
    range: ScrapeRange,
    interval: 'hour' | 'day',
  ): Promise<ScrapeTimeseriesRow[]> {
    const unit = interval === 'day' ? 'day' : 'hour';
    const rows: Row[] = await this.ormRepository.query(
      `SELECT (date_trunc('${unit}', scraped_at AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS time,
              source_name,
              COUNT(*) AS run_count,
              COUNT(*) FILTER (WHERE status = 'FAILURE') AS failure_count,
              AVG(duration_ms) AS avg_ms
       FROM scrape_source_health
       WHERE scraped_at >= $1 AND scraped_at < $2
       GROUP BY 1, 2
       ORDER BY 1, 2`,
      [range.from, range.to],
    );
    return rows.map((row) => ({
      time: new Date(row.time as Date),
      sourceName: String(row.source_name),
      runCount: Number(row.run_count),
      failureCount: Number(row.failure_count),
      avgMs: row.avg_ms === null ? null : Math.round(Number(row.avg_ms)),
    }));
  }

  async findFailures(
    query: ScrapeFailureQuery,
  ): Promise<[ScrapeSourceHealth[], number]> {
    const qb = this.ormRepository
      .createQueryBuilder('s')
      .where('s.status = :status', { status: ScrapeStatus.FAILURE })
      .andWhere('s.scrapedAt >= :from AND s.scrapedAt < :to', {
        from: query.from,
        to: query.to,
      });
    if (query.sourceName) {
      qb.andWhere('s.sourceName = :sourceName', {
        sourceName: query.sourceName,
      });
    }
    const [rows, total] = await qb
      .orderBy('s.scrapedAt', 'DESC')
      .addOrderBy('s.id', 'DESC')
      .skip(query.skip)
      .take(query.take)
      .getManyAndCount();
    return [rows.map((row) => this.toDomain(row)), total];
  }

  async findLatestBySource(
    sourceNames: string[],
  ): Promise<ScrapeSourceLatest[]> {
    if (sourceNames.length === 0) return [];
    const rows: Row[] = await this.ormRepository.query(
      `WITH last AS (
         SELECT DISTINCT ON (source_name) source_name, scraped_at, status
         FROM scrape_source_health
         WHERE source_name = ANY($1)
         ORDER BY source_name, scraped_at DESC, id DESC
       ), last_ok AS (
         SELECT source_name, MAX(scraped_at) AS last_success_at
         FROM scrape_source_health
         WHERE source_name = ANY($1) AND status = 'SUCCESS'
         GROUP BY source_name
       )
       SELECT l.source_name,
              l.scraped_at AS last_run_at,
              l.status AS last_status,
              o.last_success_at,
              (SELECT COUNT(*) FROM scrape_source_health f
                WHERE f.source_name = l.source_name
                  AND f.status = 'FAILURE'
                  AND (o.last_success_at IS NULL OR f.scraped_at > o.last_success_at)
              ) AS consecutive_failures
       FROM last l
       LEFT JOIN last_ok o ON o.source_name = l.source_name`,
      [sourceNames],
    );
    return rows.map((row) => ({
      sourceName: String(row.source_name),
      lastRunAt: new Date(row.last_run_at as Date),
      lastStatus: row.last_status as ScrapeStatus,
      lastSuccessAt:
        row.last_success_at === null
          ? null
          : new Date(row.last_success_at as Date),
      consecutiveFailures: Number(row.consecutive_failures),
    }));
  }

  async findFirstRunAt(sourceName: string, since: Date): Promise<Date | null> {
    const rows: Row[] = await this.ormRepository.query(
      `SELECT MIN(scraped_at) AS first_run_at
       FROM scrape_source_health
       WHERE source_name = $1 AND scraped_at >= $2`,
      [sourceName, since],
    );
    const value = rows[0]?.first_run_at ?? null;
    return value === null ? null : new Date(value);
  }

  private toDomain(row: ScrapeSourceHealthOrmEntity): ScrapeSourceHealth {
    return new ScrapeSourceHealth({ ...row });
  }
}

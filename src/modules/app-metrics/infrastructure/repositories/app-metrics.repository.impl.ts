import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppEventInput, AppEventType } from '../../domain/app-event';
import {
  AppDailyInstall,
  AppDailyUsers,
  AppEventAggregate,
  AppEventAggregateQuery,
  AppEventBucket,
  AppEventGroupKey,
  AppInstallEventQuery,
  AppInstallListRow,
  AppInstallProfile,
  AppMetricFilter,
  AppMetricRange,
  AppMetricsMeta,
  AppMetricsRepository,
  AppStoredEvent,
} from '../../domain/repositories/app-metrics.repository';
import { AppDailyInstallOrmEntity } from '../orm/app-daily-install.orm-entity';
import { AppEventMetricOrmEntity } from '../orm/app-event-metric.orm-entity';
import { AppEventOrmEntity } from '../orm/app-event.orm-entity';

const ONE_HOUR_MINUTES = 60;
const ONE_DAY_MINUTES = 1440;
const INSERT_CHUNK = 500;

type Row = Record<string, string | number | Date | null>;

function num(value: string | number | Date | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

function kstTrunc(unit: 'hour' | 'day', column: string): string {
  return `(date_trunc('${unit}', ${column} AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')`;
}

/** 집계 조회에서 묶을 수 있는 열. 사용자 입력이 SQL에 직접 들어가지 않도록 여기서만 고른다. */
const GROUP_COLUMNS: Record<Exclude<AppEventGroupKey, 'time'>, string> = {
  eventType: 'event_type',
  name: 'name',
  route: 'route',
  previousRoute: 'previous_route',
  appVersion: 'app_version',
};

/** 필터 조건을 params에 이어 붙인다. prefix는 테이블 별칭. */
function appendFilter(
  filter: AppMetricFilter,
  params: unknown[],
  prefix = '',
): string {
  let where = '';
  if (filter.appVersion) {
    params.push(filter.appVersion);
    where += ` AND ${prefix}app_version = $${params.length}`;
  }
  if (filter.platform) {
    params.push(filter.platform);
    where += ` AND ${prefix}platform = $${params.length}`;
  }
  return where;
}

function dayString(value: string | number | Date | null): string {
  if (value instanceof Date) {
    // pg는 date를 로컬 0시 Date로 돌려준다.
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

@Injectable()
export class AppMetricsRepositoryImpl implements AppMetricsRepository {
  constructor(
    @InjectRepository(AppEventOrmEntity)
    private readonly eventRepository: Repository<AppEventOrmEntity>,
    @InjectRepository(AppEventMetricOrmEntity)
    private readonly metricRepository: Repository<AppEventMetricOrmEntity>,
    @InjectRepository(AppDailyInstallOrmEntity)
    private readonly installRepository: Repository<AppDailyInstallOrmEntity>,
  ) {}

  async insertEvents(events: AppEventInput[]): Promise<Set<string>> {
    const inserted = new Set<string>();
    for (let start = 0; start < events.length; start += INSERT_CHUNK) {
      const chunk = events.slice(start, start + INSERT_CHUNK);
      const params: unknown[] = [];
      const values = chunk.map((e) => {
        const base = params.length;
        params.push(
          e.eventId,
          e.eventType,
          e.name,
          e.route,
          e.previousRoute,
          e.params === null ? null : JSON.stringify(e.params),
          e.installId,
          e.sessionId,
          e.appVersion,
          e.platform,
          e.osVersion,
          e.occurredAt,
        );
        const p = (n: number) => `$${base + n}`;
        return `(${p(1)}::uuid, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}::jsonb, ${p(7)}::uuid, ${p(8)}::uuid, ${p(9)}, ${p(10)}, ${p(11)}, ${p(12)})`;
      });
      const rows: Row[] = await this.eventRepository.query(
        `INSERT INTO app_events
           (event_id, event_type, name, route, previous_route, params,
            install_id, session_id, app_version, platform, os_version, occurred_at)
         VALUES ${values.join(', ')}
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        params,
      );
      for (const row of rows) inserted.add(String(row.event_id));
    }
    return inserted;
  }

  async upsertBuckets(buckets: AppEventBucket[]): Promise<void> {
    for (let start = 0; start < buckets.length; start += INSERT_CHUNK) {
      const chunk = buckets.slice(start, start + INSERT_CHUNK);
      const params: unknown[] = [];
      const values = chunk.map((b) => {
        const base = params.length;
        params.push(
          b.bucketStart,
          b.eventType,
          b.name,
          b.route,
          b.previousRoute,
          b.appVersion,
          b.platform,
          b.eventCount,
        );
        const p = (n: number) => `$${base + n}`;
        return `(${p(1)}, ${ONE_HOUR_MINUTES}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, ${p(8)})`;
      });
      await this.metricRepository.query(
        `INSERT INTO app_event_metrics
           (bucket_start, bucket_minutes, event_type, name, route, previous_route,
            app_version, platform, event_count)
         VALUES ${values.join(', ')}
         ON CONFLICT (bucket_start, bucket_minutes, event_type, name, route, previous_route, app_version, platform)
         DO UPDATE SET event_count = app_event_metrics.event_count + EXCLUDED.event_count`,
        params,
      );
    }
  }

  async insertDailyInstalls(rows: AppDailyInstall[]): Promise<void> {
    for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
      const chunk = rows.slice(start, start + INSERT_CHUNK);
      await this.installRepository
        .createQueryBuilder()
        .insert()
        .values(
          chunk.map((r) => Object.assign(new AppDailyInstallOrmEntity(), r)),
        )
        .orIgnore()
        .execute();
    }
  }

  async aggregate(query: AppEventAggregateQuery): Promise<AppEventAggregate[]> {
    const params: unknown[] = [query.from, query.to];
    let where = 'bucket_start >= $1 AND bucket_start < $2';
    if (query.eventType) {
      params.push(query.eventType);
      where += ` AND event_type = $${params.length}`;
    }
    if (query.names && query.names.length > 0) {
      params.push(query.names);
      where += ` AND name = ANY($${params.length})`;
    }
    where += appendFilter(query.filter, params);

    const selects = query.groupBy.map((key) =>
      key === 'time'
        ? `${kstTrunc(query.interval === 'day' ? 'day' : 'hour', 'bucket_start')} AS time`
        : `${GROUP_COLUMNS[key]} AS "${key}"`,
    );
    const group =
      selects.length > 0
        ? `GROUP BY ${selects.map((_, i) => String(i + 1)).join(', ')}`
        : '';
    const order = query.groupBy.includes('time')
      ? 'ORDER BY time ASC, count DESC'
      : 'ORDER BY count DESC';

    const rows: Row[] = await this.metricRepository.query(
      `SELECT ${selects.map((s) => `${s}, `).join('')}SUM(event_count)::bigint AS count
       FROM app_event_metrics
       WHERE ${where}
       ${group}
       ${order}`,
      params,
    );

    const optional = (value: string | number | Date | null | undefined) =>
      value === undefined
        ? undefined
        : value === '' || value === null
          ? null
          : String(value);

    return rows
      .filter((row) => num(row.count) > 0)
      .map((row) => ({
        time: row.time !== undefined ? new Date(row.time as Date) : undefined,
        eventType:
          row.eventType !== undefined
            ? (String(row.eventType) as AppEventType)
            : undefined,
        name: row.name !== undefined ? String(row.name) : undefined,
        route: optional(row.route),
        previousRoute: optional(row.previousRoute),
        appVersion:
          row.appVersion !== undefined ? String(row.appVersion) : undefined,
        count: num(row.count),
      }));
  }

  async countUsers(
    range: AppMetricRange,
    filter: AppMetricFilter,
    eventType?: AppEventType,
  ): Promise<number> {
    const params: unknown[] = [range.from, range.to];
    let where =
      'occurred_at >= $1 AND occurred_at < $2 AND install_id IS NOT NULL';
    if (eventType) {
      params.push(eventType);
      where += ` AND event_type = $${params.length}`;
    }
    where += appendFilter(filter, params);
    const rows: Row[] = await this.eventRepository.query(
      `SELECT COUNT(DISTINCT install_id)::int AS n FROM app_events WHERE ${where}`,
      params,
    );
    return num(rows[0]?.n);
  }

  async countUsersByHour(
    range: AppMetricRange,
    filter: AppMetricFilter,
  ): Promise<{ time: Date; userCount: number }[]> {
    const params: unknown[] = [range.from, range.to];
    const where =
      'occurred_at >= $1 AND occurred_at < $2 AND install_id IS NOT NULL' +
      appendFilter(filter, params);
    const rows: Row[] = await this.eventRepository.query(
      `SELECT ${kstTrunc('hour', 'occurred_at')} AS time,
              COUNT(DISTINCT install_id)::int AS n
       FROM app_events WHERE ${where}
       GROUP BY 1 ORDER BY 1`,
      params,
    );
    return rows.map((row) => ({
      time: new Date(row.time as Date),
      userCount: num(row.n),
    }));
  }

  async dailyUsers(
    fromDay: string,
    toDay: string,
    filter: AppMetricFilter,
  ): Promise<AppDailyUsers[]> {
    const params: unknown[] = [fromDay, toDay];
    const where = appendFilter(filter, params, 'd.');
    const rows: Row[] = await this.installRepository.query(
      `WITH first AS (
         SELECT install_id, MIN(day) AS first_day
         FROM app_daily_installs GROUP BY install_id
       )
       SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS user_count,
              COUNT(*) FILTER (WHERE f.first_day = d.day)::int AS new_install_count
       FROM app_daily_installs d JOIN first f USING (install_id)
       WHERE d.day BETWEEN $1::date AND $2::date${where}
       GROUP BY d.day ORDER BY d.day`,
      params,
    );
    return rows.map((row) => ({
      day: dayString(row.day),
      userCount: num(row.user_count),
      newInstallCount: num(row.new_install_count),
    }));
  }

  async usersByVersion(
    fromDay: string,
    toDay: string,
    filter: AppMetricFilter,
  ): Promise<{ appVersion: string; userCount: number }[]> {
    const params: unknown[] = [fromDay, toDay];
    const where = appendFilter(filter, params);
    const rows: Row[] = await this.installRepository.query(
      `SELECT app_version, COUNT(DISTINCT install_id)::int AS n
       FROM app_daily_installs
       WHERE day BETWEEN $1::date AND $2::date${where}
       GROUP BY 1 ORDER BY 2 DESC, 1 DESC`,
      params,
    );
    return rows.map((row) => ({
      appVersion: String(row.app_version),
      userCount: num(row.n),
    }));
  }

  async usersByOs(
    fromDay: string,
    toDay: string,
    filter: AppMetricFilter,
  ): Promise<
    { platform: string; osVersion: string | null; userCount: number }[]
  > {
    const params: unknown[] = [fromDay, toDay];
    const where = appendFilter(filter, params);
    const rows: Row[] = await this.installRepository.query(
      `SELECT platform, os_version, COUNT(DISTINCT install_id)::int AS n
       FROM app_daily_installs
       WHERE day BETWEEN $1::date AND $2::date${where}
       GROUP BY 1, 2 ORDER BY 3 DESC, 1, 2`,
      params,
    );
    return rows.map((row) => ({
      platform: String(row.platform),
      osVersion: row.os_version === null ? null : String(row.os_version),
      userCount: num(row.n),
    }));
  }

  async meta(): Promise<AppMetricsMeta> {
    const query = (sql: string): Promise<Row[]> =>
      this.installRepository.query(sql);
    const [first, versions, platforms] = await Promise.all([
      query(
        `SELECT to_char(MIN(day), 'YYYY-MM-DD') AS day FROM app_daily_installs`,
      ),
      query(
        `SELECT DISTINCT app_version FROM app_daily_installs ORDER BY 1 DESC`,
      ),
      query(`SELECT DISTINCT platform FROM app_daily_installs ORDER BY 1`),
    ]);
    const firstDay = first[0]?.day ?? null;
    return {
      firstDay: firstDay ? dayString(firstDay) : null,
      appVersions: versions.map((row) => String(row.app_version)),
      platforms: platforms.map((row) => String(row.platform)),
    };
  }

  async findErrors(
    range: AppMetricRange,
    filter: AppMetricFilter & { name?: string },
    skip: number,
    take: number,
  ): Promise<[AppStoredEvent[], number]> {
    const qb = this.eventRepository
      .createQueryBuilder('e')
      .where('e.eventType = :type', { type: 'error' })
      .andWhere('e.occurredAt >= :from AND e.occurredAt < :to', range);
    if (filter.appVersion) {
      qb.andWhere('e.appVersion = :appVersion', {
        appVersion: filter.appVersion,
      });
    }
    if (filter.platform) {
      qb.andWhere('e.platform = :platform', { platform: filter.platform });
    }
    if (filter.name) qb.andWhere('e.name = :name', { name: filter.name });
    const [rows, total] = await qb
      .orderBy('e.occurredAt', 'DESC')
      .addOrderBy('e.id', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    return [rows.map((row) => this.toStoredEvent(row)), total];
  }

  async findInstalls(
    range: AppMetricRange,
    filter: AppMetricFilter,
    skip: number,
    take: number,
  ): Promise<[AppInstallListRow[], number]> {
    const params: unknown[] = [range.from, range.to];
    const where =
      'occurred_at >= $1 AND occurred_at < $2 AND install_id IS NOT NULL' +
      appendFilter(filter, params);
    params.push(take, skip);
    // 목록에 드는 설치는 기간·필터로 고르고, 순서는 기간과 상관없는 원본 전체의 마지막 기록으로 정한다.
    const rows: Row[] = await this.eventRepository.query(
      `WITH members AS (
         SELECT install_id,
                COUNT(DISTINCT (occurred_at AT TIME ZONE 'Asia/Seoul')::date)::int AS active_days
         FROM app_events WHERE ${where}
         GROUP BY install_id
       ),
       last AS (
         SELECT install_id, MAX(occurred_at) AS last_at
         FROM app_events
         WHERE install_id IN (SELECT install_id FROM members)
         GROUP BY install_id
       )
       SELECT m.install_id, m.active_days, COUNT(*) OVER ()::int AS total
       FROM members m LEFT JOIN last l USING (install_id)
       ORDER BY l.last_at DESC NULLS LAST, m.install_id
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const total =
      rows.length > 0
        ? num(rows[0].total)
        : skip > 0
          ? await this.countUsers(range, filter)
          : 0;
    return [
      rows.map((row) => ({
        installId: String(row.install_id),
        activeDays: num(row.active_days),
      })),
      total,
    ];
  }

  async installProfiles(installIds: string[]): Promise<AppInstallProfile[]> {
    if (installIds.length === 0) return [];
    const rows: Row[] = await this.eventRepository.query(
      `WITH ids AS (SELECT unnest($1::uuid[]) AS install_id),
       d AS (
         SELECT install_id,
                to_char(MIN(day), 'YYYY-MM-DD') AS first_day,
                to_char(MAX(day), 'YYYY-MM-DD') AS last_day,
                COUNT(*)::int AS day_count
         FROM app_daily_installs WHERE install_id = ANY($1::uuid[])
         GROUP BY install_id
       ),
       dl AS (
         SELECT DISTINCT ON (install_id) install_id, app_version, platform, os_version
         FROM app_daily_installs WHERE install_id = ANY($1::uuid[])
         ORDER BY install_id, day DESC
       ),
       ef AS (
         SELECT install_id,
                to_char(MIN(occurred_at) AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS first_day
         FROM app_events WHERE install_id = ANY($1::uuid[])
         GROUP BY install_id
       ),
       el AS (
         SELECT DISTINCT ON (install_id) install_id, occurred_at, app_version, platform, os_version
         FROM app_events WHERE install_id = ANY($1::uuid[])
         ORDER BY install_id, occurred_at DESC, id DESC
       )
       SELECT ids.install_id,
              COALESCE(d.first_day, ef.first_day) AS first_day,
              d.last_day,
              COALESCE(d.day_count, 0) AS day_count,
              el.occurred_at AS last_at,
              COALESCE(el.app_version, dl.app_version) AS app_version,
              COALESCE(el.platform, dl.platform) AS platform,
              CASE WHEN el.install_id IS NULL THEN dl.os_version ELSE el.os_version END AS os_version
       FROM ids
       LEFT JOIN d USING (install_id)
       LEFT JOIN dl USING (install_id)
       LEFT JOIN ef USING (install_id)
       LEFT JOIN el USING (install_id)
       WHERE d.install_id IS NOT NULL OR el.install_id IS NOT NULL`,
      [installIds],
    );
    return rows.map((row) => ({
      installId: String(row.install_id),
      firstSeenDay: dayString(row.first_day),
      lastSeenDay: row.last_day === null ? null : dayString(row.last_day),
      dayCount: num(row.day_count),
      lastUsedAt: row.last_at === null ? null : new Date(row.last_at),
      appVersion: String(row.app_version ?? ''),
      platform: String(row.platform ?? ''),
      osVersion: row.os_version === null ? null : String(row.os_version),
    }));
  }

  async installActivity(
    installId: string,
    since: Date,
  ): Promise<{ sessionCount: number; errorCount: number }> {
    const rows: Row[] = await this.eventRepository.query(
      `SELECT COUNT(DISTINCT session_id)::int AS sessions,
              COUNT(*) FILTER (WHERE event_type = 'error')::int AS errors
       FROM app_events WHERE install_id = $1 AND occurred_at >= $2`,
      [installId, since],
    );
    return {
      sessionCount: num(rows[0]?.sessions),
      errorCount: num(rows[0]?.errors),
    };
  }

  async findInstallEvent(
    installId: string,
    id: number,
    since: Date,
  ): Promise<AppStoredEvent | null> {
    const row = await this.eventRepository
      .createQueryBuilder('e')
      .where('e.id = :id AND e.installId = :installId', { id, installId })
      .andWhere('e.occurredAt >= :since', { since })
      .getOne();
    return row ? this.toStoredEvent(row) : null;
  }

  async findInstallEvents(
    query: AppInstallEventQuery,
  ): Promise<AppStoredEvent[]> {
    if (query.take <= 0) return [];
    const order = query.direction === 'older' ? 'DESC' : 'ASC';
    const qb = this.eventRepository
      .createQueryBuilder('e')
      .where('e.installId = :installId', { installId: query.installId })
      .andWhere('e.occurredAt >= :since', { since: query.since });
    if (query.position) {
      qb.andWhere(
        `(e.occurredAt, e.id) ${query.direction === 'older' ? '<' : '>'} (:at, :id)`,
        { at: query.position.occurredAt, id: query.position.id },
      );
    }
    const rows = await qb
      .orderBy('e.occurredAt', order)
      .addOrderBy('e.id', order)
      .limit(query.take)
      .getMany();
    return rows.map((row) => this.toStoredEvent(row));
  }

  async rollUpToDaily(before: Date): Promise<number> {
    const rows: Row[] = await this.metricRepository.query(
      `WITH old AS (
         DELETE FROM app_event_metrics
         WHERE bucket_minutes = ${ONE_HOUR_MINUTES} AND bucket_start < $1
         RETURNING bucket_start, event_type, name, route, previous_route,
                   app_version, platform, event_count
       ),
       agg AS (
         SELECT ${kstTrunc('day', 'bucket_start')} AS day, event_type, name, route,
                previous_route, app_version, platform, SUM(event_count)::int AS event_count
         FROM old GROUP BY 1, 2, 3, 4, 5, 6, 7
       ),
       ins AS (
         INSERT INTO app_event_metrics
           (bucket_start, bucket_minutes, event_type, name, route, previous_route,
            app_version, platform, event_count)
         SELECT day, ${ONE_DAY_MINUTES}, event_type, name, route, previous_route,
                app_version, platform, event_count
         FROM agg
         ON CONFLICT (bucket_start, bucket_minutes, event_type, name, route, previous_route, app_version, platform)
         DO UPDATE SET event_count = app_event_metrics.event_count + EXCLUDED.event_count
         RETURNING 1
       )
       SELECT (SELECT COUNT(*) FROM old)::int AS n, (SELECT COUNT(*) FROM ins)::int AS inserted`,
      [before],
    );
    return num(rows[0]?.n);
  }

  async deleteEventsBefore(before: Date): Promise<number> {
    const result = await this.eventRepository
      .createQueryBuilder()
      .delete()
      .where('occurred_at < :before', { before })
      .execute();
    return result.affected ?? 0;
  }

  private toStoredEvent(row: AppEventOrmEntity): AppStoredEvent {
    return {
      id: row.id,
      eventType: row.eventType,
      name: row.name,
      route: row.route,
      previousRoute: row.previousRoute,
      installId: row.installId,
      sessionId: row.sessionId,
      appVersion: row.appVersion,
      platform: row.platform,
      osVersion: row.osVersion,
      params: row.params,
      occurredAt: row.occurredAt,
    };
  }
}

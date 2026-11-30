import { Column, Entity, PrimaryColumn } from 'typeorm';

/** pg_stat_statements의 쿼리 모양(queryid)별 정규화 SQL. 시간별 값은 db_query_metrics에 둔다. */
@Entity('db_queries')
export class DbQueryOrmEntity {
  @PrimaryColumn({ name: 'query_id', type: 'bigint' })
  queryId: string;

  @Column({ name: 'query', type: 'text' })
  query: string;

  @Column({ name: 'first_seen_at', type: 'timestamptz' })
  firstSeenAt: Date;

  @Column({ name: 'last_seen_at', type: 'timestamptz' })
  lastSeenAt: Date;
}

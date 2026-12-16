import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('season_batting_stats')
@Index(['seasonYear', 'teamCode', 'playerName'], { unique: true })
@Index(['seasonYear', 'rank'])
export class SeasonBattingStatOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'season_year', type: 'smallint' })
  seasonYear: number;

  @Column({ name: 'team_code', type: 'varchar', length: 16 })
  teamCode: string;

  @Column({ name: 'team_name', type: 'varchar', length: 64 })
  teamName: string;

  @Column({ name: 'player_name', type: 'varchar', length: 64 })
  playerName: string;

  @Column({ name: 'rank', type: 'smallint' })
  rank: number;

  @Column({ name: 'qualified', type: 'boolean', default: false })
  qualified: boolean;

  @Column({
    name: 'batting_average',
    type: 'decimal',
    precision: 4,
    scale: 3,
    nullable: true,
  })
  battingAverage: string | null;

  @Column({ name: 'games', type: 'smallint' })
  games: number;

  @Column({ name: 'plate_appearances', type: 'smallint' })
  plateAppearances: number;

  @Column({ name: 'at_bats', type: 'smallint' })
  atBats: number;

  @Column({ name: 'runs', type: 'smallint' })
  runs: number;

  @Column({ name: 'hits', type: 'smallint' })
  hits: number;

  @Column({ name: 'doubles', type: 'smallint' })
  doubles: number;

  @Column({ name: 'triples', type: 'smallint' })
  triples: number;

  @Column({ name: 'home_runs', type: 'smallint' })
  homeRuns: number;

  @Column({ name: 'total_bases', type: 'smallint' })
  totalBases: number;

  @Column({ name: 'rbi', type: 'smallint' })
  rbi: number;

  @Column({ name: 'sacrifice_hits', type: 'smallint' })
  sacrificeHits: number;

  @Column({ name: 'sacrifice_flies', type: 'smallint' })
  sacrificeFlies: number;

  // 아래는 KBO 기록실 Basic2·주루 페이지 값 (KAN-163). 그 전 행과 찾지 못한 선수는 null.
  @Column({ name: 'walks', type: 'smallint', nullable: true })
  walks: number | null;

  @Column({ name: 'intentional_walks', type: 'smallint', nullable: true })
  intentionalWalks: number | null;

  @Column({ name: 'hit_by_pitch', type: 'smallint', nullable: true })
  hitByPitch: number | null;

  @Column({ name: 'strikeouts', type: 'smallint', nullable: true })
  strikeouts: number | null;

  @Column({
    name: 'grounded_into_double_plays',
    type: 'smallint',
    nullable: true,
  })
  groundedIntoDoublePlays: number | null;

  @Column({
    name: 'slugging_pct',
    type: 'decimal',
    precision: 5,
    scale: 3,
    nullable: true,
  })
  sluggingPct: string | null;

  @Column({
    name: 'on_base_pct',
    type: 'decimal',
    precision: 4,
    scale: 3,
    nullable: true,
  })
  onBasePct: string | null;

  @Column({
    name: 'ops',
    type: 'decimal',
    precision: 5,
    scale: 3,
    nullable: true,
  })
  ops: string | null;

  @Column({
    name: 'scoring_position_avg',
    type: 'decimal',
    precision: 4,
    scale: 3,
    nullable: true,
  })
  scoringPositionAvg: string | null;

  @Column({ name: 'stolen_bases', type: 'smallint', nullable: true })
  stolenBases: number | null;

  @Column({ name: 'caught_stealing', type: 'smallint', nullable: true })
  caughtStealing: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

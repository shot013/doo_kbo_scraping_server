import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** KBO 선수 이동 현황의 원본 공시 한 줄 (KAN-113). 잘못 들어온 줄은 관리 화면 없이 DB에서 직접 고친다. */
@Entity('player_transactions')
@Index(
  'UQ_player_transactions_row',
  ['announcedOn', 'categoryCode', 'teamCode', 'playerName', 'position'],
  { unique: true },
)
export class PlayerTransactionOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'announced_on', type: 'date' })
  announcedOn: string;

  @Column({ name: 'category_code', type: 'smallint' })
  categoryCode: number;

  @Column({ name: 'category_name', type: 'varchar', length: 30 })
  categoryName: string;

  @Column({ name: 'team_code', type: 'varchar', length: 4 })
  teamCode: string;

  @Column({ name: 'player_name', type: 'varchar', length: 40 })
  playerName: string;

  @Column({ name: 'position', type: 'varchar', length: 20, default: '' })
  position: string;

  @Column({ name: 'note', type: 'varchar', length: 100, default: '' })
  note: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  PlayerTransaction,
  PlayerTransactionData,
} from '../../domain/entities/player-transaction.entity';
import { PlayerTransactionRepository } from '../../domain/repositories/player-transaction.repository';
import { PlayerTransactionOrmEntity } from '../orm/player-transaction.orm-entity';

const CONFLICT_COLUMNS = [
  'announced_on',
  'category_code',
  'team_code',
  'player_name',
  'position',
];

@Injectable()
export class PlayerTransactionRepositoryImpl implements PlayerTransactionRepository {
  constructor(
    @InjectRepository(PlayerTransactionOrmEntity)
    private readonly ormRepository: Repository<PlayerTransactionOrmEntity>,
  ) {}

  async upsertMany(
    items: PlayerTransactionData[],
    savedAt: Date,
  ): Promise<void> {
    if (items.length === 0) return;
    // updated_at을 직접 넣어 덮어쓴다. 바뀐 값이 없어도 "마지막으로 저장한 시각"이 앞으로 간다.
    await this.ormRepository
      .createQueryBuilder()
      .insert()
      .into(PlayerTransactionOrmEntity)
      .values(items.map((item) => ({ ...item, updatedAt: savedAt })))
      .orUpdate(['category_name', 'note', 'updated_at'], CONFLICT_COLUMNS)
      .execute();
  }

  async findBetween(
    from: string,
    to: string | null,
  ): Promise<PlayerTransaction[]> {
    const query = this.ormRepository
      .createQueryBuilder('t')
      .where('t.announcedOn >= :from', { from })
      .orderBy('t.announcedOn', 'DESC')
      .addOrderBy('t.id', 'ASC');
    if (to !== null) query.andWhere('t.announcedOn <= :to', { to });
    const rows = await query.getMany();
    return rows.map((row) => this.toDomain(row));
  }

  async findLastSavedAt(): Promise<Date | null> {
    const row = await this.ormRepository
      .createQueryBuilder('t')
      .select('MAX(t.updatedAt)', 'lastSavedAt')
      .getRawOne<{ lastSavedAt: Date | string | null }>();
    const value = row?.lastSavedAt ?? null;
    return value === null ? null : new Date(value);
  }

  private toDomain(row: PlayerTransactionOrmEntity): PlayerTransaction {
    return new PlayerTransaction({ ...row });
  }
}

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppNoticeData } from '../../domain/app-notice-rules';
import { AppNotice } from '../../domain/entities/app-notice.entity';
import { AppNoticeRepository } from '../../domain/repositories/app-notice.repository';
import { AppNoticeOrmEntity } from '../orm/app-notice.orm-entity';

@Injectable()
export class AppNoticeRepositoryImpl implements AppNoticeRepository {
  constructor(
    @InjectRepository(AppNoticeOrmEntity)
    private readonly ormRepository: Repository<AppNoticeOrmEntity>,
  ) {}

  async findPage(skip: number, take: number): Promise<[AppNotice[], number]> {
    const [rows, total] = await this.ormRepository.findAndCount({
      order: { updatedAt: 'DESC', id: 'DESC' },
      skip,
      take,
    });
    return [rows.map((row) => this.toDomain(row)), total];
  }

  async findEnabled(): Promise<AppNotice[]> {
    const rows = await this.ormRepository.find({ where: { enabled: true } });
    return rows.map((row) => this.toDomain(row));
  }

  async findById(id: number): Promise<AppNotice | null> {
    const row = await this.ormRepository.findOne({ where: { id } });
    return row ? this.toDomain(row) : null;
  }

  async create(data: AppNoticeData): Promise<AppNotice> {
    const saved = await this.ormRepository.save(
      this.ormRepository.create(this.toOrm(data)),
    );
    return this.toDomain(saved);
  }

  async update(id: number, data: AppNoticeData): Promise<AppNotice | null> {
    const row = await this.ormRepository.findOne({ where: { id } });
    if (!row) return null;
    const saved = await this.ormRepository.save(
      Object.assign(row, this.toOrm(data)),
    );
    return this.toDomain(saved);
  }

  async delete(id: number): Promise<boolean> {
    const result = await this.ormRepository.delete({ id });
    return (result.affected ?? 0) > 0;
  }

  // 새 엔티티 인스턴스는 선언된 필드(id 포함)를 undefined로 가지고 있어 기존 행에 덮으면 id가 지워진다.
  // 그래서 저장할 필드만 담은 평범한 객체로 만든다.
  private toOrm(data: AppNoticeData): Partial<AppNoticeOrmEntity> {
    return {
      type: data.type,
      title: data.title,
      message: data.message,
      enabled: data.enabled,
      startsAt: data.startsAt,
      endsAt: data.endsAt,
      minVersion: data.minVersion,
    };
  }

  private toDomain(row: AppNoticeOrmEntity): AppNotice {
    return new AppNotice({
      id: row.id,
      type: row.type,
      title: row.title,
      message: row.message,
      enabled: row.enabled,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      minVersion: row.minVersion,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}

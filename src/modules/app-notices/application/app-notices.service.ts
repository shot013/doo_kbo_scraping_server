import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  buildPaginatedResult,
  normalizePagination,
  PaginatedResult,
  PaginationParams,
} from '../../../common/pagination/pagination';
import {
  AppNoticeData,
  mergeNotice,
  noticeStatus,
  parseNoticePatch,
  selectActiveNotice,
} from '../domain/app-notice-rules';
import {
  AppNotice,
  AppNoticeStatus,
  AppNoticeType,
} from '../domain/entities/app-notice.entity';
import {
  APP_NOTICE_REPOSITORY,
  type AppNoticeRepository,
} from '../domain/repositories/app-notice.repository';

/** 앱에 내려가는 공지. 최소 버전과 켜짐 여부는 넣지 않는다. */
export interface PublicAppNotice {
  id: number;
  type: AppNoticeType;
  title: string;
  message: string;
  startsAt: string | null;
  endsAt: string | null;
}

export interface AdminAppNotice extends PublicAppNotice {
  enabled: boolean;
  minVersion: string | null;
  status: AppNoticeStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAppNoticeList extends PaginatedResult<AdminAppNotice> {
  serverTime: string;
}

@Injectable()
export class AppNoticesService {
  constructor(
    @Inject(APP_NOTICE_REPOSITORY)
    private readonly repository: AppNoticeRepository,
  ) {}

  async findActive(
    appVersion: string | undefined,
    now: Date = new Date(),
  ): Promise<{ notice: PublicAppNotice | null }> {
    const notices = await this.repository.findEnabled();
    const notice = selectActiveNotice(notices, now, appVersion);
    return { notice: notice ? this.toPublic(notice) : null };
  }

  async list(
    params: PaginationParams = {},
    now: Date = new Date(),
  ): Promise<AdminAppNoticeList> {
    const { page, limit, skip } = normalizePagination(params);
    const [notices, total] = await this.repository.findPage(skip, limit);
    return {
      serverTime: now.toISOString(),
      ...buildPaginatedResult(
        notices.map((notice) => this.toAdmin(notice, now)),
        total,
        page,
        limit,
      ),
    };
  }

  async create(body: unknown): Promise<AdminAppNotice> {
    const data = this.validate(null, body);
    const created = await this.repository.create(data);
    return this.toAdmin(created, new Date());
  }

  async update(id: number, body: unknown): Promise<AdminAppNotice> {
    const current = await this.repository.findById(id);
    if (!current) throw new NotFoundException(`app notice ${id} not found`);
    const data = this.validate(current, body);
    const updated = await this.repository.update(id, data);
    if (!updated) throw new NotFoundException(`app notice ${id} not found`);
    return this.toAdmin(updated, new Date());
  }

  async remove(id: number): Promise<{ id: number; deleted: true }> {
    const deleted = await this.repository.delete(id);
    if (!deleted) throw new NotFoundException(`app notice ${id} not found`);
    return { id, deleted: true };
  }

  private validate(base: AppNoticeData | null, body: unknown): AppNoticeData {
    const patch = parseNoticePatch(body);
    if (!patch.ok) throw new BadRequestException(patch.reason);
    const merged = mergeNotice(base, patch.value);
    if (!merged.ok) throw new BadRequestException(merged.reason);
    return merged.value;
  }

  private toPublic(notice: AppNotice): PublicAppNotice {
    return {
      id: notice.id,
      type: notice.type,
      title: notice.title,
      message: notice.message,
      startsAt: notice.startsAt?.toISOString() ?? null,
      endsAt: notice.endsAt?.toISOString() ?? null,
    };
  }

  private toAdmin(notice: AppNotice, now: Date): AdminAppNotice {
    return {
      ...this.toPublic(notice),
      enabled: notice.enabled,
      minVersion: notice.minVersion,
      status: noticeStatus(notice, now),
      createdAt: notice.createdAt.toISOString(),
      updatedAt: notice.updatedAt.toISOString(),
    };
  }
}

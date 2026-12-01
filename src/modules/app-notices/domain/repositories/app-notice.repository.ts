import { AppNotice } from '../entities/app-notice.entity';
import { AppNoticeData } from '../app-notice-rules';

export const APP_NOTICE_REPOSITORY = Symbol('APP_NOTICE_REPOSITORY');

export interface AppNoticeRepository {
  /** 최근에 고친 순으로 한 페이지와 전체 개수. */
  findPage(skip: number, take: number): Promise<[AppNotice[], number]>;
  /** 켜진 공지만. 시각·버전 판정은 domain의 `selectActiveNotice()`가 한다. */
  findEnabled(): Promise<AppNotice[]>;
  findById(id: number): Promise<AppNotice | null>;
  create(data: AppNoticeData): Promise<AppNotice>;
  /** 없으면 null. */
  update(id: number, data: AppNoticeData): Promise<AppNotice | null>;
  /** 지웠으면 true, 없으면 false. */
  delete(id: number): Promise<boolean>;
}

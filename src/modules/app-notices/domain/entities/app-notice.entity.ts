export const APP_NOTICE_TYPES = ['maintenance', 'force_update', 'etc'] as const;
export type AppNoticeType = (typeof APP_NOTICE_TYPES)[number];

/** 관리자 화면의 상태. `noticeStatus()`가 지금 시각으로 계산하며 저장하지 않는다. */
export type AppNoticeStatus = 'active' | 'scheduled' | 'off' | 'ended';

export interface AppNoticeProps {
  id: number;
  type: AppNoticeType;
  title: string;
  message: string;
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  /** 강제 업데이트일 때만 값이 있다. 이보다 낮은 앱 버전에만 공지가 뜬다. */
  minVersion: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 앱 진입을 막는 공지 (점검, 강제 업데이트, 그 외). */
export class AppNotice {
  readonly id: number;
  readonly type: AppNoticeType;
  readonly title: string;
  readonly message: string;
  readonly enabled: boolean;
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
  readonly minVersion: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(props: AppNoticeProps) {
    Object.assign(this, props);
  }
}

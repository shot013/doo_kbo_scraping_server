import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** 한국 날짜별로 이벤트를 보낸 설치. 사용자 수·새 설치 수의 근거라 계속 보관한다. */
@Entity('app_daily_installs')
@Index('IDX_app_daily_installs_install_id_day', ['installId', 'day'])
export class AppDailyInstallOrmEntity {
  @PrimaryColumn({ name: 'day', type: 'date' })
  day: string;

  @PrimaryColumn({ name: 'install_id', type: 'uuid' })
  installId: string;

  @Column({ name: 'app_version', type: 'varchar', length: 32 })
  appVersion: string;

  @Column({ name: 'platform', type: 'varchar', length: 16 })
  platform: string;

  @Column({ name: 'os_version', type: 'varchar', length: 64, nullable: true })
  osVersion: string | null;
}

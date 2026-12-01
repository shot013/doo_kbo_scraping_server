import { Controller, Get, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import {
  ScrapeStatusResult,
  ScrapeStatusService,
} from './scrape-status.service';

@Controller('admin/scrape')
@UseGuards(AdminAuthGuard)
export class ScrapeStatusController {
  constructor(private readonly service: ScrapeStatusService) {}

  /** 기간 인자 없이 지금 기준으로 소스 9개의 수집 상태를 돌려준다. */
  @Get('status')
  status(): Promise<ScrapeStatusResult> {
    return this.service.getStatus();
  }
}

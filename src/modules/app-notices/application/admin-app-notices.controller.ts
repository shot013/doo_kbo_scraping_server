import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { parsePositiveIntQuery } from '../../../common/http/query-params';
import { AdminAuthGuard } from '../../admin-auth/application/admin-auth.guard';
import {
  AdminAppNotice,
  AdminAppNoticeList,
  AppNoticesService,
} from './app-notices.service';

function parseId(id: string): number {
  return parsePositiveIntQuery('id', id) as number;
}

/** 관리자 웹 "앱 공지" 화면. 서버 CORS가 GET·POST만 허용하므로 수정·삭제도 POST다. */
@Controller('admin/app-notices')
@UseGuards(AdminAuthGuard)
export class AdminAppNoticesController {
  constructor(private readonly service: AppNoticesService) {}

  @Get()
  async list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ): Promise<AdminAppNoticeList> {
    return this.service.list({
      page: parsePositiveIntQuery('page', page),
      limit: parsePositiveIntQuery('limit', limit),
    });
  }

  @Post()
  async create(@Body() body: unknown): Promise<AdminAppNotice> {
    return this.service.create(body);
  }

  @Post(':id')
  @HttpCode(200)
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminAppNotice> {
    return this.service.update(parseId(id), body);
  }

  @Post(':id/delete')
  @HttpCode(200)
  async remove(
    @Param('id') id: string,
  ): Promise<{ id: number; deleted: true }> {
    return this.service.remove(parseId(id));
  }
}

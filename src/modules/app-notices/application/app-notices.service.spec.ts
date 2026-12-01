import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AppNoticeData } from '../domain/app-notice-rules';
import { AppNotice } from '../domain/entities/app-notice.entity';
import { AppNoticesService } from './app-notices.service';

const now = new Date('2026-12-01T12:00:00Z');
const created = new Date('2026-12-01T10:00:00Z');

function stored(data: AppNoticeData, id = 1): AppNotice {
  return new AppNotice({ id, ...data, createdAt: created, updatedAt: created });
}

const maintenance: AppNoticeData = {
  type: 'maintenance',
  title: '서버 점검',
  message: '잠시 뒤 다시 열어 주세요',
  enabled: true,
  startsAt: new Date('2026-12-01T11:00:00Z'),
  endsAt: new Date('2026-12-01T13:00:00Z'),
  minVersion: null,
};

describe('AppNoticesService', () => {
  function setup(notices: AppNotice[] = []) {
    const repo = {
      findPage: jest.fn().mockResolvedValue([notices, notices.length]),
      findEnabled: jest
        .fn()
        .mockResolvedValue(notices.filter((n) => n.enabled)),
      findById: jest
        .fn()
        .mockImplementation((id: number) =>
          Promise.resolve(notices.find((n) => n.id === id) ?? null),
        ),
      create: jest
        .fn()
        .mockImplementation((data: AppNoticeData) =>
          Promise.resolve(stored(data, 9)),
        ),
      update: jest
        .fn()
        .mockImplementation((id: number, data: AppNoticeData) =>
          Promise.resolve(stored(data, id)),
        ),
      delete: jest
        .fn()
        .mockImplementation((id: number) =>
          Promise.resolve(notices.some((n) => n.id === id)),
        ),
    };
    const service = new AppNoticesService(repo);
    return { repo, service };
  }

  it('returns null when there is no notice', async () => {
    const { service } = setup();
    await expect(service.findActive('2.1.0', now)).resolves.toEqual({
      notice: null,
    });
  });

  it('returns the public view of the active notice without admin fields', async () => {
    const { service } = setup([stored(maintenance, 3)]);
    await expect(service.findActive(undefined, now)).resolves.toEqual({
      notice: {
        id: 3,
        type: 'maintenance',
        title: '서버 점검',
        message: '잠시 뒤 다시 열어 주세요',
        startsAt: '2026-12-01T11:00:00.000Z',
        endsAt: '2026-12-01T13:00:00.000Z',
      },
    });
  });

  it('lists a page of notices with the computed status', async () => {
    const { repo, service } = setup([
      stored(maintenance, 1),
      stored({ ...maintenance, enabled: false }, 2),
    ]);
    const result = await service.list({ page: 2, limit: 10 }, now);
    expect(repo.findPage).toHaveBeenCalledWith(10, 10);
    expect(result).toMatchObject({
      serverTime: now.toISOString(),
      total: 2,
      page: 2,
      limit: 10,
      totalPages: 1,
    });
    expect(result.data.map((n) => [n.id, n.status])).toEqual([
      [1, 'active'],
      [2, 'off'],
    ]);
    expect(result.data[0]).toMatchObject({
      enabled: true,
      minVersion: null,
      createdAt: created.toISOString(),
    });
  });

  it('creates a validated notice', async () => {
    const { repo, service } = setup();
    const result = await service.create({
      type: 'force_update',
      title: ' 업데이트 ',
      message: '새 버전이 나왔어요',
      minVersion: '2.1.0',
    });
    expect(repo.create).toHaveBeenCalledWith({
      type: 'force_update',
      title: '업데이트',
      message: '새 버전이 나왔어요',
      enabled: false,
      startsAt: null,
      endsAt: null,
      minVersion: '2.1.0',
    });
    expect(result).toMatchObject({ id: 9, status: 'off' });
  });

  it('rejects invalid input with 400', async () => {
    const { repo, service } = setup();
    await expect(
      service.create({ type: 'force_update', title: 't', message: 'm' }),
    ).rejects.toThrow(BadRequestException);
    await expect(service.create('x')).rejects.toThrow(BadRequestException);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('updates by merging into the stored notice', async () => {
    const { repo, service } = setup([stored(maintenance, 4)]);
    await service.update(4, { enabled: false });
    expect(repo.update).toHaveBeenCalledWith(4, {
      ...maintenance,
      enabled: false,
    });
  });

  it('returns 404 for unknown ids', async () => {
    const { service } = setup();
    await expect(service.update(5, { enabled: true })).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.remove(5)).rejects.toThrow(NotFoundException);
  });

  it('deletes an existing notice', async () => {
    const { service } = setup([stored(maintenance, 7)]);
    await expect(service.remove(7)).resolves.toEqual({ id: 7, deleted: true });
  });
});

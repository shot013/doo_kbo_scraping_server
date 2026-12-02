import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import {
  COLLECTED_TRANSACTION_CATEGORIES,
  KBO_TRANSACTION_CATEGORY as C,
} from '../../../player-movements/domain/entities/player-transaction.entity';
import {
  PLAYER_TRANSACTION_PAGE_SIZE,
  PlayerTransactionScraper,
  parseTradeListPage,
  splitPlayer,
} from './player-transaction.scraper';

/** 2026-12-01 운영 서버에서 받은 실제 KBO GetTradeList 응답. */
function loadFixture(name: string): unknown {
  return JSON.parse(
    readFileSync(join(__dirname, '__fixtures__', name), 'utf8'),
  ) as unknown;
}

describe('parseTradeListPage', () => {
  it('트레이드 표의 날짜·항목·받은 구단·선수·비고를 읽는다', () => {
    const page = parseTradeListPage(
      loadFixture('kbo-trade-list-2026-bdsc11-trade.json'),
      C.TRADE,
    );

    expect(page.totalCount).toBe(8);
    expect(page.skipped).toBe(0);
    expect(page.rows).toHaveLength(8);
    expect(page.rows[0]).toEqual({
      announcedOn: '2026-11-20',
      categoryCode: C.TRADE,
      categoryName: '트레이드',
      teamCode: 'LT',
      playerName: '임지열',
      position: '외야수',
      note: '키움→롯데',
    });
  });

  it('2차 드래프트 비고는 트레이드와 같은 "보낸 구단→받은 구단" 형식이다 (2025)', () => {
    const page = parseTradeListPage(
      loadFixture('kbo-trade-list-2025-bdsc15-second-draft.json'),
      C.SECOND_DRAFT,
    );

    expect(page.rows).toHaveLength(17);
    expect(page.rows[0]).toMatchObject({
      announcedOn: '2025-11-20',
      categoryName: '2차 드래프트',
      teamCode: 'HT',
      playerName: '이태양',
      note: '한화→KIA',
    });
    expect(page.rows.every((row) => /^\S+→\S+$/.test(row.note))).toBe(true);
  });

  it('신인 지명권 트레이드는 "신인(지명권)"과 설명이 붙은 비고로 나온다', () => {
    const page = parseTradeListPage(
      loadFixture('kbo-trade-list-2025-bdsc11-trade-with-draft-picks.json'),
      C.TRADE,
    );

    expect(page.rows[1]).toMatchObject({
      teamCode: 'NC',
      playerName: '신인',
      position: '지명권',
      note: '2027 신인드래프트 3R, 삼성→NC',
    });
  });

  it('FA 계약·자격취득·보상선수·임의해지 표를 읽는다', () => {
    expect(
      parseTradeListPage(
        loadFixture('kbo-trade-list-2026-bdsc13-fa-contract.json'),
        C.FA_CONTRACT,
      ).rows[3],
    ).toMatchObject({ teamCode: 'OB', playerName: '양의지', note: '' });
    const eligible = parseTradeListPage(
      loadFixture('kbo-trade-list-2026-bdsc14-fa-eligible-page1.json'),
      C.FA_ELIGIBLE,
    );
    expect(eligible.totalCount).toBe(22);
    expect(eligible.rows).toHaveLength(20);
    expect(
      parseTradeListPage(
        loadFixture('kbo-trade-list-2026-bdsc16-compensation.json'),
        C.FA_COMPENSATION,
      ).rows,
    ).toEqual([expect.objectContaining({ teamCode: 'HH', note: 'KIA→한화' })]);
    expect(
      parseTradeListPage(
        loadFixture('kbo-trade-list-2026-bdsc8-voluntary-retire.json'),
        C.VOLUNTARY_RETIRE,
      ).rows,
    ).toHaveLength(8);
  });

  it('새로 수집하는 항목(5·9·21·23)의 실제 응답을 읽는다 (KAN-123)', () => {
    const registration = parseTradeListPage(
      loadFixture('kbo-trade-list-2026-bdsc5-registration-page1.json'),
      C.REGISTRATION,
    );
    expect(registration.totalCount).toBe(81);
    expect(registration.rows).toHaveLength(10);
    expect(registration.rows[0]).toEqual({
      announcedOn: '2026-09-17',
      categoryCode: C.REGISTRATION,
      categoryName: '소속선수 추가 등록',
      teamCode: 'HT',
      playerName: '박종혁',
      position: '내야수',
      note: '육성선수 말소',
    });
    expect(
      parseTradeListPage(
        loadFixture('kbo-trade-list-2026-bdsc9-reinstatement.json'),
        C.REINSTATEMENT,
      ).rows,
    ).toEqual([
      expect.objectContaining({
        teamCode: 'LG',
        playerName: '고우석',
        note: '임의해지일:2024.2.14',
      }),
    ]);
    const rehab = parseTradeListPage(
      loadFixture('kbo-trade-list-2026-bdsc21-rehab.json'),
      C.REHAB,
    );
    expect(rehab.rows).toHaveLength(28);
    expect(rehab.rows[0]).toMatchObject({
      categoryName: '치료·재활명단',
      teamCode: 'SS',
      note: '10일',
    });
    const foreignRehab = parseTradeListPage(
      loadFixture('kbo-trade-list-2026-bdsc23-foreign-rehab.json'),
      C.FOREIGN_REHAB,
    );
    expect(foreignRehab.rows).toHaveLength(12);
    expect(foreignRehab.rows[0]).toMatchObject({
      categoryName: '재활선수(외국인 선수)',
      teamCode: 'NC',
      playerName: '테일러',
    });
  });

  it('쪽을 넘겨 줄이 없으면 빈 목록과 전체 개수를 준다', () => {
    expect(
      parseTradeListPage(
        loadFixture('kbo-trade-list-2026-bdsc2-page2-empty.json'),
        C.MILITARY_RESERVE,
      ),
    ).toEqual({ rows: [], totalCount: 39, skipped: 0 });
  });

  it('모르는 팀이나 날짜 형식이 다른 줄은 버리고 센다', () => {
    const cells = (texts: string[]) => ({
      row: texts.map((text) => ({ Text: text })),
    });
    const page = parseTradeListPage(
      {
        code: '100',
        totalCnt: 3,
        rows: [
          cells(['2026-11-30', '군보류', '상무', '가(투수)', '']),
          cells(['11.30', '군보류', 'LG', '나(투수)', '']),
          cells(['2026-11-30', '군보류', 'LG', '<b>다</b>(투수)', '']),
        ],
      },
      C.MILITARY_RESERVE,
    );

    expect(page.skipped).toBe(2);
    expect(page.rows).toEqual([
      expect.objectContaining({ teamCode: 'LG', playerName: '다' }),
    ]);
  });

  it('성공 코드가 아니거나 rows가 없으면 페이지 구조가 바뀐 것으로 보고 던진다', () => {
    expect(() => parseTradeListPage({ code: '200', rows: [] }, 11)).toThrow(
      /Unexpected KBO trade list response/,
    );
    expect(() => parseTradeListPage({ code: '100' }, 11)).toThrow();
    expect(() => parseTradeListPage(null, 11)).toThrow();
  });
});

describe('splitPlayer', () => {
  it('이름과 괄호 안 포지션을 나눈다', () => {
    expect(splitPlayer('임지열(외야수)')).toEqual({
      playerName: '임지열',
      position: '외야수',
    });
    expect(splitPlayer('홍길동')).toEqual({
      playerName: '홍길동',
      position: '',
    });
  });
});

describe('PlayerTransactionScraper.scrape', () => {
  const empty = { code: '100', totalCnt: 0, rows: [] };
  const militaryRow = (n: number) => ({
    row: ['2026-11-30', '군보류', 'LG', `선수${n}(투수)`, ''].map((Text) => ({
      Text,
    })),
  });
  let requests: URLSearchParams[];

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    requests = [];
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function mockFetch(
    respond: (params: URLSearchParams, attempt: number) => unknown,
  ): void {
    const attempts = new Map<string, number>();
    jest.spyOn(global, 'fetch').mockImplementation((_input, init) => {
      const params = new URLSearchParams(init?.body as string);
      requests.push(params);
      const key = params.toString();
      const attempt = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, attempt);
      const body = respond(params, attempt);
      if (body instanceof Error) return Promise.reject(body);
      return Promise.resolve(new Response(JSON.stringify(body)));
    });
  }

  async function run(years: number[]) {
    const promise = new PlayerTransactionScraper().scrape(years);
    await jest.runAllTimersAsync();
    return promise;
  }

  it('항목마다 차례로 요청하고, 전체 개수가 한 쪽보다 많으면 다음 쪽을 받는다', async () => {
    const total = PLAYER_TRANSACTION_PAGE_SIZE + 1;
    mockFetch((params) => {
      if (params.get('bdSc') !== String(C.MILITARY_RESERVE)) return empty;
      const page = Number(params.get('pageNo'));
      const count = page === 1 ? PLAYER_TRANSACTION_PAGE_SIZE : 1;
      return {
        code: '100',
        totalCnt: total,
        rows: Array.from({ length: count }, (_, i) =>
          militaryRow((page - 1) * PLAYER_TRANSACTION_PAGE_SIZE + i),
        ),
      };
    });

    const rows = await run([2026]);

    expect(rows).toHaveLength(total);
    expect(requests.map((p) => [p.get('bdSc'), p.get('pageNo')])).toEqual([
      [String(C.MILITARY_RESERVE), '1'],
      [String(C.MILITARY_RESERVE), '2'],
      ...COLLECTED_TRANSACTION_CATEGORIES.filter(
        (code) => code !== C.MILITARY_RESERVE,
      ).map((code) => [String(code), '1']),
    ]);
    expect(requests[0].get('seasonId')).toBe('2026');
    expect(requests[0].get('listCount')).toBe(
      String(PLAYER_TRANSACTION_PAGE_SIZE),
    );
  });

  it('연도를 여러 개 주면 연도마다 모든 항목을 받는다', async () => {
    mockFetch(() => empty);

    await run([2025, 2026]);

    expect(requests).toHaveLength(COLLECTED_TRANSACTION_CATEGORIES.length * 2);
    expect(requests[0].get('seasonId')).toBe('2025');
    expect(requests[requests.length - 1].get('seasonId')).toBe('2026');
  });

  it('요청이 한 번 실패하면 한 번 더 시도한다', async () => {
    mockFetch((params, attempt) =>
      params.get('bdSc') === String(C.TRADE) && attempt === 1
        ? new Error('timeout')
        : empty,
    );

    await run([2026]);

    expect(requests).toHaveLength(COLLECTED_TRANSACTION_CATEGORIES.length + 1);
  });

  it('다시 시도해도 실패하면 던진다', async () => {
    mockFetch((params) =>
      params.get('bdSc') === String(C.TRADE) ? new Error('timeout') : empty,
    );

    const promise = new PlayerTransactionScraper().scrape([2026]);
    const assertion = expect(promise).rejects.toThrow('timeout');
    await jest.runAllTimersAsync();
    await assertion;
  });
});

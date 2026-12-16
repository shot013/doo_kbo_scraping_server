import { Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  SEASON_HITTER_DETAIL_SOURCE_URL,
  SEASON_HITTER_SOURCE_URL,
  SEASON_RUNNER_SOURCE_URL,
  SeasonStatsScraper,
  buildPostbackForm,
  dedupeByStatKey,
  findPageTargets,
  mergeBattingRows,
  parseBattingBasicCells,
  parseBattingDetailCells,
  parsePitchingCells,
  parseRunningCells,
  readTableCells,
} from './season-stats.scraper';

const FORM_PREFIX = 'ctl00$ctl00$ctl00$cphContents$cphContents$cphContents$';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__', name), 'utf8');
}

const PAGES: Record<string, [string, string]> = {
  [SEASON_HITTER_SOURCE_URL]: [
    'kbo-hitter-basic1-lg-page1-20261216.html',
    'kbo-hitter-basic1-lg-page2-20261216.html',
  ],
  [SEASON_HITTER_DETAIL_SOURCE_URL]: [
    'kbo-hitter-basic2-lg-page1-20261216.html',
    'kbo-hitter-basic2-lg-page2-20261216.html',
  ],
  [SEASON_RUNNER_SOURCE_URL]: [
    'kbo-runner-basic-lg-page1-20261216.html',
    'kbo-runner-basic-lg-page2-20261216.html',
  ],
};

/** LG 표본의 줄을 "기록이 없습니다" 한 줄로 바꾸고 쪽 번호를 지워 선수가 없는 팀 응답처럼 만든다. */
function emptyTeamPage(name: string): string {
  const $ = cheerio.load(fixture(name));
  $('table.tData01 tbody').html(
    '<tr><td colspan="16">기록이 없습니다.</td></tr>',
  );
  $('.paging').empty();
  return $.html();
}

/** 표본 페이지의 시즌 드롭다운 선택을 바꿔 그 시즌을 고른 응답처럼 만든다. */
function showSeason(html: string, seasonYear: number): string {
  const $ = cheerio.load(html);
  const select = $('select[name$="ddlSeason$ddlSeason"]');
  select.find('option').removeAttr('selected');
  select.find(`option[value="${seasonYear}"]`).attr('selected', 'selected');
  return $.html();
}

function row(teamCode: string, playerName: string, games: number, rank = 1) {
  return { teamCode, playerName, games, rank };
}

describe('dedupeByStatKey', () => {
  it('같은 팀·같은 이름은 경기 수가 많은 행 하나만 남기고 처음 나온 자리를 유지한다', () => {
    const onDuplicate = jest.fn();
    const result = dedupeByStatKey(
      [
        row('LG', '김윤식', 3, 1),
        row('LG', '임찬규', 20, 2),
        row('LG', '김윤식', 25, 3),
      ],
      onDuplicate,
    );

    expect(result).toEqual([
      row('LG', '김윤식', 25, 3),
      row('LG', '임찬규', 20, 2),
    ]);
    expect(onDuplicate).toHaveBeenCalledWith(
      row('LG', '김윤식', 25, 3),
      row('LG', '김윤식', 3, 1),
    );
  });

  it('경기 수가 같으면 먼저 나온 행을 남긴다', () => {
    const result = dedupeByStatKey([
      row('HT', '이승민', 5, 1),
      row('HT', '이승민', 5, 2),
    ]);

    expect(result).toEqual([row('HT', '이승민', 5, 1)]);
  });

  it('이름이 같아도 팀이 다르면 둘 다 남긴다', () => {
    const rows = [row('SS', '이승민', 30), row('HT', '이승민', 4)];

    expect(dedupeByStatKey(rows)).toEqual(rows);
  });
});

describe('KBO 기록실 페이지 읽기 (2026-12-16 LG 표본)', () => {
  it('Basic1 첫 줄을 기본 타격 기록으로 읽는다', () => {
    const $ = cheerio.load(fixture('kbo-hitter-basic1-lg-page1-20261216.html'));
    const rows = readTableCells($).map(parseBattingBasicCells);

    expect(rows).toHaveLength(30);
    expect(rows[0]).toEqual({
      teamCode: 'LG',
      teamName: 'LG 트윈스',
      playerName: '오스틴',
      rank: 1,
      battingAverage: '0.331',
      games: 144,
      plateAppearances: 640,
      atBats: 543,
      runs: 114,
      hits: 180,
      doubles: 34,
      triples: 4,
      homeRuns: 41,
      totalBases: 345,
      rbi: 127,
      sacrificeHits: 0,
      sacrificeFlies: 4,
    });
  });

  it('Basic2에서 볼넷·삼진·장타율·출루율·OPS·득점권 타율을, "-"는 null로 읽는다', () => {
    const $ = cheerio.load(fixture('kbo-hitter-basic2-lg-page1-20261216.html'));
    const rows = readTableCells($).map(parseBattingDetailCells);

    expect(rows[0]).toEqual({
      teamCode: 'LG',
      playerName: '오스틴',
      battingAverage: '0.331',
      walks: 81,
      intentionalWalks: 8,
      hitByPitch: 12,
      strikeouts: 95,
      groundedIntoDoublePlays: 9,
      sluggingPct: '0.635',
      onBasePct: '0.427',
      ops: '1.062',
      scoringPositionAvg: '0.385',
    });
    const noPa = rows.find((detail) => detail.playerName === '조원태');
    expect(noPa).toMatchObject({
      battingAverage: null,
      sluggingPct: null,
      onBasePct: null,
      ops: null,
    });
  });

  it('주루 페이지에서 도루와 도루 실패를 읽는다', () => {
    const $ = cheerio.load(fixture('kbo-runner-basic-lg-page1-20261216.html'));
    const rows = readTableCells($).map(parseRunningCells);

    expect(rows[0]).toEqual({
      teamCode: 'LG',
      playerName: '박해민',
      games: 144,
      stolenBases: 42,
      caughtStealing: 17,
    });
  });

  it('투수 Basic1 한 줄을 읽고 이닝 분수를 소수 표기로 바꾼다', () => {
    const cells =
      '1|임찬규|LG|3.03|27|11|7|0|0|0.611|160 1/3|152|12|48|5|117|60|54|1.25'.split(
        '|',
      );

    expect(parsePitchingCells(cells)).toMatchObject({
      teamCode: 'LG',
      playerName: '임찬규',
      era: '3.03',
      inningsPitched: '160.1',
      strikeoutsPitched: 117,
      whip: '1.25',
    });
  });

  it('한 칸짜리 "기록이 없습니다" 줄은 읽지 않는다', () => {
    const $ = cheerio.load(
      '<table class="tData01"><tbody><tr><td colspan="16">기록이 없습니다.</td></tr></tbody></table>',
    );

    expect(readTableCells($)).toEqual([]);
  });

  it('칸이 모자란 줄은 오류로 거른다', () => {
    expect(() => parseRunningCells(['1', '박해민', 'LG'])).toThrow(
      'Expected at least 7 cells',
    );
  });
});

describe('쪽 넘김 postback', () => {
  it('첫 쪽에서는 둘째 쪽 대상만, 둘째 쪽에서는 첫 쪽 대상만 돌려준다', () => {
    const page1 = cheerio.load(
      fixture('kbo-hitter-basic1-lg-page1-20261216.html'),
    );
    const page2 = cheerio.load(
      fixture('kbo-hitter-basic1-lg-page2-20261216.html'),
    );

    expect(findPageTargets(page1)).toEqual([`${FORM_PREFIX}ucPager$btnNo2`]);
    expect(findPageTargets(page2)).toEqual([`${FORM_PREFIX}ucPager$btnNo1`]);
  });

  it('숨은 값과 드롭다운 선택값을 담고 덮어쓸 값을 반영한다', () => {
    const $ = cheerio.load(fixture('kbo-hitter-basic1-lg-page1-20261216.html'));
    const form = buildPostbackForm($, `${FORM_PREFIX}ucPager$btnNo2`, {
      [`${FORM_PREFIX}ddlSeries$ddlSeries`]: '0',
    });

    expect(form.get('__EVENTTARGET')).toBe(`${FORM_PREFIX}ucPager$btnNo2`);
    expect(form.get('__VIEWSTATE')).toBe('VIEWSTATE-fixture');
    expect(form.get(`${FORM_PREFIX}ddlTeam$ddlTeam`)).toBe('LG');
    expect(form.get(`${FORM_PREFIX}ddlSeason$ddlSeason`)).toBe('2026');
    expect(form.get(`${FORM_PREFIX}hfPage`)).toBe('1');
  });
});

describe('mergeBattingRows', () => {
  const basic = (playerName: string, battingAverage: string, games: number) =>
    parseBattingBasicCells([
      '1',
      playerName,
      'LG',
      battingAverage,
      String(games),
      ...Array<string>(11).fill('0'),
    ]);
  const detail = (playerName: string, battingAverage: string, walks: number) =>
    parseBattingDetailCells([
      '1',
      playerName,
      'LG',
      battingAverage,
      String(walks),
      '0',
      '0',
      '0',
      '0',
      '0.400',
      '0.350',
      '0.750',
      '0',
      '0.300',
    ]);
  const running = (playerName: string, games: number, stolenBases: number) =>
    parseRunningCells([
      '1',
      playerName,
      'LG',
      String(games),
      '0',
      String(stolenBases),
      '1',
    ]);

  it('같은 팀·이름의 Basic2·주루 값을 붙이고, 못 찾으면 null로 둔다', () => {
    const result = mergeBattingRows(
      [basic('오스틴', '0.331', 144), basic('새얼굴', '0.200', 3)],
      [detail('오스틴', '0.331', 81)],
      [running('오스틴', 144, 5)],
    );

    expect(result.stats[0]).toMatchObject({
      playerName: '오스틴',
      walks: 81,
      ops: '0.750',
      stolenBases: 5,
      caughtStealing: 1,
    });
    expect(result.stats[1]).toMatchObject({
      playerName: '새얼굴',
      walks: null,
      ops: null,
      stolenBases: null,
    });
    expect(result.missingDetail).toBe(1);
    expect(result.missingRunning).toBe(1);
  });

  it('동명이인은 타율·경기 수가 같은 행을 고르고, 정할 수 없으면 비워 둔다', () => {
    const result = mergeBattingRows(
      [basic('이승민', '0.250', 30)],
      [detail('이승민', '0.100', 1), detail('이승민', '0.250', 9)],
      [running('이승민', 30, 2), running('이승민', 30, 0)],
    );

    expect(result.stats[0].walks).toBe(9);
    expect(result.stats[0].stolenBases).toBeNull();
  });
});

describe('SeasonStatsScraper.scrapeBatting', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    jest
      .spyOn(global, 'setTimeout')
      .mockImplementation((callback: () => void) => {
        callback();
        return 0 as unknown as NodeJS.Timeout;
      });
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation((input, init) => {
        const [page1, page2] = PAGES[input as string];
        const body = new URLSearchParams(
          typeof init?.body === 'string' ? init.body : '',
        );
        const isPage2 = body.get('__EVENTTARGET')?.endsWith('btnNo2') ?? false;
        const team = body.get(`${FORM_PREFIX}ddlTeam$ddlTeam`);
        const season = body.get(`${FORM_PREFIX}ddlSeason$ddlSeason`);
        const html =
          team && team !== 'LG'
            ? emptyTeamPage(page1)
            : fixture(isPage2 ? page2 : page1);
        return Promise.resolve(
          new Response(season === '2025' ? showSeason(html, 2025) : html, {
            status: 200,
            headers: { 'set-cookie': 'ASP.NET_SessionId=abc; path=/' },
          }),
        );
      });
  });

  afterEach(() => jest.restoreAllMocks());

  it('requestDelayMs를 넘기면 모든 요청 사이를 그만큼 쉰다', async () => {
    const scraper = new SeasonStatsScraper();

    await scraper.scrapeBatting(2026, 120_000);

    const waits = (
      global.setTimeout as unknown as jest.Mock<unknown, [unknown, number]>
    ).mock.calls.map(([, ms]) => ms);
    expect(waits).toHaveLength(3 * 12);
    expect(new Set(waits)).toEqual(new Set([120_000]));
  });

  it('세 페이지를 팀마다 모든 쪽까지 받아 선수별로 합친다', async () => {
    const scraper = new SeasonStatsScraper();
    const warn = jest.spyOn(Logger.prototype, 'warn');

    const stats = await scraper.scrapeBatting(2026);

    // 페이지마다 GET 1번 + 팀 필터 10번 + LG 둘째 쪽 1번
    expect(fetchMock).toHaveBeenCalledTimes(3 * 12);
    expect(stats).toHaveLength(31);
    expect(warn).not.toHaveBeenCalled();
    expect(stats.find((stat) => stat.playerName === '오스틴')).toMatchObject({
      homeRuns: 41,
      walks: 81,
      strikeouts: 95,
      ops: '1.062',
      stolenBases: 5,
      caughtStealing: 2,
    });
    expect(stats.find((stat) => stat.playerName === '함창건')).toMatchObject({
      plateAppearances: 3,
      strikeouts: 2,
      stolenBases: 0,
    });

    const teamPost = fetchMock.mock.calls[1] as [string, { body: string }];
    const form = new URLSearchParams(teamPost[1].body);
    expect(teamPost[1]).toMatchObject({ method: 'POST' });
    expect(form.get('__EVENTTARGET')).toBe(`${FORM_PREFIX}ddlTeam$ddlTeam`);
    expect(form.get(`${FORM_PREFIX}ddlTeam$ddlTeam`)).toBe('LT');
    expect(form.get(`${FORM_PREFIX}ddlSeries$ddlSeries`)).toBe('0');
    expect(teamPost[1]).toMatchObject({
      headers: { Cookie: 'ASP.NET_SessionId=abc' },
    });
  });

  it('지난 시즌은 시즌 드롭다운을 먼저 postback하고 그 폼 상태로 팀을 고른다', async () => {
    const scraper = new SeasonStatsScraper();

    const stats = await scraper.scrapeBatting(2025);

    // 페이지마다 GET 1번 + 시즌 postback 1번 + 팀 필터 10번 + LG 둘째 쪽 1번
    expect(fetchMock).toHaveBeenCalledTimes(3 * 13);
    expect(stats).toHaveLength(31);
    const seasonPost = new URLSearchParams(
      (fetchMock.mock.calls[1] as [string, { body: string }])[1].body,
    );
    expect(seasonPost.get('__EVENTTARGET')).toBe(
      `${FORM_PREFIX}ddlSeason$ddlSeason`,
    );
    expect(seasonPost.get(`${FORM_PREFIX}ddlSeason$ddlSeason`)).toBe('2025');
    const teamPost = new URLSearchParams(
      (fetchMock.mock.calls[2] as [string, { body: string }])[1].body,
    );
    expect(teamPost.get(`${FORM_PREFIX}ddlSeason$ddlSeason`)).toBe('2025');
  });

  it('페이지의 시즌이 요청 시즌과 다르면 저장하지 않도록 실패한다', async () => {
    const scraper = new SeasonStatsScraper();

    await expect(scraper.scrapeBatting(2027)).rejects.toThrow(
      'shows season 2026, expected 2027',
    );
  });

  it('폼 상태가 빠진 페이지를 받으면 한 번 더 받고, 또 빠지면 실패한다', async () => {
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(new Response('<html></html>', { status: 200 })),
    );
    const scraper = new SeasonStatsScraper();

    await expect(scraper.scrapeBatting(2026)).resolves.toHaveLength(31);

    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response('<html></html>', { status: 200 })),
    );
    await expect(scraper.scrapeBatting(2026)).rejects.toThrow(
      'missing ASP.NET form state',
    );
  });

  it('실패한 요청은 한 번 더 보낸다', async () => {
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(new Response('', { status: 503 })),
    );
    const scraper = new SeasonStatsScraper();

    const stats = await scraper.scrapeBatting(2026);

    expect(stats).toHaveLength(31);
    expect(fetchMock).toHaveBeenCalledTimes(3 * 12 + 1);
  });
});

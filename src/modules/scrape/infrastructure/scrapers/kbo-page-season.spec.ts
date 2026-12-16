import * as cheerio from 'cheerio';
import { readFileSync } from 'fs';
import { join } from 'path';
import { assertPageSeason, selectedSeason } from './kbo-page-season';
import { SEASON_STATS_SEASON_SELECT_ID } from './season-stats.scraper';
import { STANDINGS_SEASON_SELECT_ID } from './standings.scraper';

/** 2026-12-01 운영 서버에서 받은 실제 페이지의 시즌 드롭다운 (선택 시즌 2026). */
function fixture(name: string): cheerio.CheerioAPI {
  return cheerio.load(
    readFileSync(join(__dirname, '__fixtures__', name), 'utf8'),
  );
}

const PAGES: Array<[string, string, string]> = [
  [
    '순위(TeamRank)',
    'kbo-team-rank-season-select-20261201.html',
    STANDINGS_SEASON_SELECT_ID,
  ],
  [
    '타자 기본기록(HitterBasic)',
    'kbo-hitter-basic-season-select-20261201.html',
    SEASON_STATS_SEASON_SELECT_ID,
  ],
  [
    '투수 기본기록(PitcherBasic)',
    'kbo-pitcher-basic-season-select-20261201.html',
    SEASON_STATS_SEASON_SELECT_ID,
  ],
];

describe.each(PAGES)('assertPageSeason: %s', (_, file, selectId) => {
  it('수집기의 select id로 실제 페이지의 선택 시즌(2026)을 읽어 통과한다', () => {
    expect(() =>
      assertPageSeason(fixture(file), selectId, 2026, 'p'),
    ).not.toThrow();
  });

  it('선택된 시즌을 읽는다', () => {
    expect(selectedSeason(fixture(file), selectId)).toBe(2026);
    expect(selectedSeason(fixture(file), 'missing')).toBeNull();
  });

  it('새해 첫날 2027을 요청했는데 페이지가 2026이면 저장하지 않도록 던진다', () => {
    expect(() => assertPageSeason(fixture(file), selectId, 2027, 'p')).toThrow(
      'p page shows season 2026, expected 2027; not saving',
    );
  });
});

describe('assertPageSeason', () => {
  it('시즌 드롭다운을 못 찾으면 던진다', () => {
    expect(() =>
      assertPageSeason(cheerio.load('<div></div>'), 'missing', 2026, 'p'),
    ).toThrow('season not found');
  });
});

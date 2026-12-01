import * as cheerio from 'cheerio';
import { assertPageSeason } from './kbo-page-season';

const ID = 'cphContents_cphContents_cphContents_ddlYear';

/** 2026-12-01 운영 서버에서 받은 TeamRank.aspx의 시즌 드롭다운 모양. */
function page(selected: string): cheerio.CheerioAPI {
  return cheerio.load(`
    <select id="${ID}">
      <option ${selected === '2026' ? 'selected="selected"' : ''} value="2026">2026</option>
      <option ${selected === '2025' ? 'selected="selected"' : ''} value="2025">2025</option>
    </select>`);
}

describe('assertPageSeason', () => {
  it('선택된 시즌이 요청 시즌과 같으면 통과한다', () => {
    expect(() => assertPageSeason(page('2026'), ID, 2026, 'p')).not.toThrow();
  });

  it('새해 첫날 2027을 요청했는데 페이지가 2026이면 저장하지 않도록 던진다', () => {
    expect(() => assertPageSeason(page('2026'), ID, 2027, 'p')).toThrow(
      'p page shows season 2026, expected 2027; not saving',
    );
  });

  it('시즌 드롭다운을 못 찾으면 던진다', () => {
    expect(() => assertPageSeason(page(''), ID, 2026, 'p')).toThrow(
      'season not found',
    );
  });
});

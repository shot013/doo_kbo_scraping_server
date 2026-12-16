import { StandingsScraper } from './standings.scraper';

const YEAR_FIELD =
  'ctl00$ctl00$ctl00$cphContents$cphContents$cphContents$ddlYear';

/** 순위 페이지의 필요한 부분만 남긴 표본(연도 드롭다운, 순위 표 한 줄). */
function page(selected: number): string {
  const options = [2026, 2025]
    .map(
      (year) =>
        `<option${year === selected ? ' selected="selected"' : ''} value="${year}">${year}</option>`,
    )
    .join('');
  return `<form><input type="hidden" name="__VIEWSTATE" value="vs" />
<select name="${YEAR_FIELD}" id="cphContents_cphContents_cphContents_ddlYear">${options}</select>
<table class="tData"><tbody><tr><td>1</td><td>LG</td><td>144</td><td>85</td><td>56</td><td>3</td><td>0.603</td><td>0</td><td>6승0무4패</td><td>2승</td><td>44-1-27</td><td>41-2-29</td></tr></tbody></table></form>`;
}

describe('StandingsScraper', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    jest
      .spyOn(global, 'setTimeout')
      .mockImplementation((callback: () => void) => {
        callback();
        return 0 as unknown as NodeJS.Timeout;
      });
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation((_, init) => {
      const body = new URLSearchParams(
        typeof init?.body === 'string' ? init.body : '',
      );
      const year = Number(body.get(YEAR_FIELD) ?? 2026);
      return Promise.resolve(
        new Response(page(year === 2025 ? 2025 : 2026), {
          status: 200,
          headers: { 'set-cookie': 'ASP.NET_SessionId=abc; path=/' },
        }),
      );
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('기본 시즌은 한 번만 받는다', async () => {
    const rows = await new StandingsScraper().scrape(2026);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rows).toEqual([
      expect.objectContaining({ teamCode: 'LG', rank: 1, gamesPlayed: 144 }),
    ]);
  });

  it('지난 시즌은 연도 드롭다운을 postback해서 받는다', async () => {
    const rows = await new StandingsScraper().scrape(2025);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, init] = fetchMock.mock.calls[1] as [
      string,
      { method: string; body: string; headers: Record<string, string> },
    ];
    expect(init.method).toBe('POST');
    expect(init.headers.Cookie).toBe('ASP.NET_SessionId=abc');
    const form = new URLSearchParams(init.body);
    expect(form.get('__EVENTTARGET')).toBe(YEAR_FIELD);
    expect(form.get(YEAR_FIELD)).toBe('2025');
    expect(form.get('__VIEWSTATE')).toBe('vs');
    expect(rows).toHaveLength(1);
  });

  it('postback 뒤에도 시즌이 다르면 저장하지 않도록 실패한다', async () => {
    await expect(new StandingsScraper().scrape(2024)).rejects.toThrow(
      'shows season 2026, expected 2024',
    );
  });
});

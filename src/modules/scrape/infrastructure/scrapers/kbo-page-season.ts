import * as cheerio from 'cheerio';

/**
 * KBO 기록 페이지의 시즌 드롭다운에서 선택된 시즌을 읽어, 요청한 시즌과 다르면 오류를 던진다.
 * 이 페이지들은 시즌을 고를 수 없이 KBO가 정한 기본 시즌을 보여 주므로, 확인하지 않으면 새해 첫날
 * 아직 지난 시즌인 내용을 새 시즌으로 저장하게 된다 (KAN-80).
 */
export function assertPageSeason(
  $: cheerio.CheerioAPI,
  selectId: string,
  expectedSeasonYear: number,
  pageName: string,
): void {
  const raw = $(`#${selectId} option[selected]`).attr('value') ?? '';
  const pageSeason = Number(raw);
  if (!/^\d{4}$/.test(raw)) {
    throw new Error(`${pageName} page season not found (#${selectId})`);
  }
  if (pageSeason !== expectedSeasonYear) {
    throw new Error(
      `${pageName} page shows season ${pageSeason}, expected ${expectedSeasonYear}; not saving`,
    );
  }
}

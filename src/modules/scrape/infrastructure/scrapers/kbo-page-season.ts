import * as cheerio from 'cheerio';

/**
 * KBO 기록 페이지의 시즌 드롭다운에서 선택된 시즌을 읽어, 요청한 시즌과 다르면 오류를 던진다.
 * 처음 GET하면 KBO가 정한 기본 시즌을 보여 주므로, 확인하지 않으면 새해 첫날 아직 지난 시즌인
 * 내용을 새 시즌으로 저장하게 된다 (KAN-80). 다른 시즌은 드롭다운 postback으로 고른다.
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

/** 시즌 드롭다운에서 선택된 시즌. 읽을 수 없으면 null. */
export function selectedSeason(
  $: cheerio.CheerioAPI,
  selectId: string,
): number | null {
  const raw = $(`#${selectId} option[selected]`).attr('value') ?? '';
  return /^\d{4}$/.test(raw) ? Number(raw) : null;
}

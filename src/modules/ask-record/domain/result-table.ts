import {
  CellValue,
  MAX_RESULT_ROWS,
  ResultColumn,
  ResultTable,
} from './ask-record';

/** SELECT 결과의 열 정보. typeId는 PostgreSQL 타입 OID. */
export interface RawField {
  name: string;
  typeId: number;
}

/** 실행 결과 원본. 값은 모두 DB가 준 글자 그대로(null 포함). */
export interface RawResult {
  fields: RawField[];
  rows: (string | null)[][];
}

const INTEGER_TYPES = new Set([20, 21, 23]); // int8, int2, int4
const DECIMAL_TYPES = new Set([700, 701, 1700]); // float4, float8, numeric

/** DB 열 이름 → 앱 표 머리글. 계산 열은 모델이 한국어 별칭을 붙인다(지시문). */
export const COLUMN_LABELS: Readonly<Record<string, string>> = {
  player_name: '선수',
  name: '선수',
  team_name: '팀',
  team_code: '팀 코드',
  season_year: '시즌',
  rank: '순위',
  qualified: '규정 충족',
  batting_average: '타율',
  games: '경기',
  plate_appearances: '타석',
  at_bats: '타수',
  runs: '득점',
  hits: '안타',
  doubles: '2루타',
  triples: '3루타',
  home_runs: '홈런',
  total_bases: '루타',
  rbi: '타점',
  sacrifice_hits: '희생번트',
  sacrifice_flies: '희생플라이',
  walks: '볼넷',
  intentional_walks: '고의4구',
  hit_by_pitch: '사구',
  strikeouts: '삼진',
  grounded_into_double_plays: '병살타',
  slugging_pct: '장타율',
  on_base_pct: '출루율',
  ops: 'OPS',
  scoring_position_avg: '득점권 타율',
  stolen_bases: '도루',
  caught_stealing: '도루 실패',
  era: '평균자책점',
  wins: '승',
  losses: '패',
  saves: '세이브',
  holds: '홀드',
  win_pct: '승률',
  innings_pitched: '이닝',
  hits_allowed: '피안타',
  home_runs_allowed: '피홈런',
  walks_allowed: '볼넷',
  strikeouts_pitched: '탈삼진',
  runs_allowed: '실점',
  earned_runs: '자책점',
  whip: 'WHIP',
  games_played: '경기',
  draws: '무',
  win_rate: '승률',
  games_behind: '승차',
  streak: '연속',
  last_10: '최근 10경기',
  home_record: '홈 성적',
  away_record: '원정 성적',
  runs_scored: '득점',
  game_date: '날짜',
  stadium: '구장',
  home_team_name: '홈',
  away_team_name: '원정',
  home_team_code: '홈 팀 코드',
  away_team_code: '원정 팀 코드',
  home_score: '홈 점수',
  away_score: '원정 점수',
  status: '상태',
  series: '시리즈',
  series_game_number: '차전',
  home_starter_pitcher: '홈 선발',
  away_starter_pitcher: '원정 선발',
  position: '포지션',
  back_number: '등번호',
  birth_date: '생일',
  height_cm: '키(cm)',
  weight_kg: '몸무게(kg)',
  school: '출신 학교',
  count: '개수',
  sum: '합계',
  max: '최고',
  min: '최저',
  avg: '평균',
};

const VALUE_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> =
  {
    status: {
      SCHEDULED: '예정',
      IN_PROGRESS: '진행 중',
      FINISHED: '종료',
      CANCELLED: '취소',
      POSTPONED: '연기',
    },
    series: {
      REGULAR: '정규시즌',
      WILDCARD: '와일드카드',
      SEMI_PLAYOFF: '준플레이오프',
      PLAYOFF: '플레이오프',
      KOREAN_SERIES: '한국시리즈',
    },
    position: {
      PITCHER: '투수',
      CATCHER: '포수',
      INFIELDER: '내야수',
      OUTFIELDER: '외야수',
    },
    qualified: { t: '예', f: '아니오', true: '예', false: '아니오' },
  };

export function columnLabel(name: string): string {
  const known = COLUMN_LABELS[name.toLowerCase()];
  if (known) return known;
  return /[가-힣]/.test(name) ? name : '값';
}

/** '160.1' → '160⅓'. 이닝은 KBO 표기(.1 = ⅓, .2 = ⅔)로 저장돼 있다. */
export function formatInnings(raw: string): string {
  const match = /^(\d+)\.([012])$/.exec(raw);
  if (!match) return raw;
  return `${match[1]}${['', '⅓', '⅔'][Number(match[2])]}`;
}

function formatDecimal(raw: string): string {
  const [, fraction = ''] = raw.split('.');
  return fraction.length > 3 ? Number(raw).toFixed(3) : raw;
}

function toCell(field: RawField, raw: string | null): CellValue {
  if (raw === null) return null;
  const name = field.name.toLowerCase();
  const mapped = VALUE_LABELS[name]?.[raw];
  if (mapped) return mapped;
  if (INTEGER_TYPES.has(field.typeId)) {
    const value = Number(raw);
    return Number.isSafeInteger(value) ? value : raw;
  }
  if (DECIMAL_TYPES.has(field.typeId)) return formatDecimal(raw);
  if (name === 'innings_pitched') return formatInnings(raw);
  return raw;
}

/** 앱 근거 표로 바꾼다. 실행기가 11행까지 읽어 오면 10행만 남기고 hasMore를 켠다. */
export function toResultTable(result: RawResult): ResultTable {
  const columns: ResultColumn[] = result.fields.map((field) => ({
    label: columnLabel(field.name),
    type:
      INTEGER_TYPES.has(field.typeId) || DECIMAL_TYPES.has(field.typeId)
        ? 'number'
        : field.name.toLowerCase() === 'innings_pitched'
          ? 'number'
          : 'text',
  }));
  const rows = result.rows
    .slice(0, MAX_RESULT_ROWS)
    .map((row) => row.map((raw, i) => toCell(result.fields[i], raw)));
  return { columns, rows, hasMore: result.rows.length > MAX_RESULT_ROWS };
}

/** COUNT·SUM 하나만 돌려준 결과가 0이나 null이면 기록이 없는 것으로 본다. */
export function isEmptyResult(result: RawResult): boolean {
  if (result.rows.length === 0) return true;
  return (
    result.rows.length === 1 &&
    result.rows[0].length === 1 &&
    (result.rows[0][0] === null ||
      (/^(count|sum)$/i.test(result.fields[0].name) &&
        Number(result.rows[0][0]) === 0))
  );
}

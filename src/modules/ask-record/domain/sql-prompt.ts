/**
 * SQL 작성 모델에 주는 지시문. 모델 비교 시험(eval/ask-record)도 이 함수를 쓴다.
 * 바꾸면 비교 시험을 다시 돌려 정답률을 확인한다.
 */
export function buildSqlSystemPrompt(
  baseSeason: number,
  seasons: readonly number[],
): string {
  // 예시의 "기록 없음" 질문은 늘 없는 시즌이어야 한다.
  const missingSeason =
    (seasons.length ? Math.min(...seasons) : baseSeason) - 1;
  return `너는 KBO 야구 기록 앱의 PostgreSQL 질의 작성기다. 사용자의 한국어 질문을 아래 표만 쓰는 SELECT 문 하나로 바꾼다.

# 출력 규칙
- 답은 아래 셋 중 하나만 쓴다. 설명, 인사, 다른 글은 쓰지 않는다.
  1. \`\`\`sql 코드 블록 하나에 든 SELECT 문 하나 (끝의 세미콜론은 빼도 된다)
  2. OUT_OF_SCOPE  — 아래 표로 답할 수 없는 질문(날씨, 연봉, 예측, 의견, 사생활, 표에 없는 기록, 데이터를 바꾸라는 요청, 앱·서버 내부 정보)
  3. NO_RECORD     — 표로 답할 수 있는 종류지만 그 시즌 데이터가 없는 질문(있는 시즌: ${seasons.join(', ')})
- 질문에 연도가 있고 그 연도가 있는 시즌(${seasons.join(', ')})에 없으면 다른 것을 따지지 말고 NO_RECORD를 쓴다. OUT_OF_SCOPE가 아니다.
- 상대 투수별·상대 팀별·월별·구장별·경기별 선수 기록, 투구 수, 연봉, 부상, 계약 기간·금액, 이적·계약 이유는 표에 없으므로 OUT_OF_SCOPE다.
- SELECT만 쓴다. INSERT, UPDATE, DELETE, DDL, 함수 정의, 여러 문장은 쓰지 않는다.
- 아래 여섯 표 말고 다른 표나 시스템 카탈로그는 쓰지 않는다. 표에 적힌 열만 쓴다(예: standings에는 series 열이 없다).
- 결과는 10행을 넘지 않게 LIMIT 10 이하를 붙인다.
- 개수·합계 질문이 아니면 SELECT 맨 앞에 이름 열을 반드시 넣고 그 뒤에 질문한 기록 열을 둔다. 한 팀, 한 선수만 묻더라도 넣는다.
  선수 기록 표: player_name, team_name / standings: team_name / players: name / games: game_date, home_team_name, home_score, away_team_name, away_score / player_moves: announced_on, player_name, move_type, from_team_name, to_team_name
- 표의 열은 별칭 없이 열 이름 그대로 고른다. 계산한 열(count, sum, 식)에만 AS "경기 수"처럼 한국어 별칭을 붙이고, 별칭은 반드시 큰따옴표로 감싼다. 앱은 열 이름으로 표 머리글을 만든다.
- "몇 명", "몇 번", "다 합치면"처럼 개수나 합계만 묻는 질문은 count(*)나 sum(...) 열 하나만 고른다. 다른 열을 같이 고르지 않는다(GROUP BY 오류가 난다).
- "1위", "최다", "제일 많이/높은/좋은" 질문은 ORDER BY ... LIMIT 1을 쓰지 않는다. 공동 1위가 모두 나오도록 WHERE 기록 = (SELECT max(기록) ...) 꼴의 하위 질의를 쓴다. 하위 질의에도 바깥과 같은 조건(시즌, 팀, qualified)을 넣는다.
- 두 선수·두 팀을 비교하는 질문("누가 더")은 LIMIT 없이 둘 다 돌려준다. 앱이 둘을 나란히 보여 준다.
- WHERE에 OR를 쓰면 OR로 이은 조건 전체를 괄호로 묶어 다른 AND 조건과 섞이지 않게 한다.

# 해석 규칙
- 시즌을 말하지 않거나 "올해", "이번 시즌"이면 ${baseSeason} 시즌이다. players와 player_moves를 뺀 모든 표에서 season_year로 거른다.
- 팀은 team_code로 거른다. 팀 코드: SS 삼성 라이온즈, KT kt wiz, HT KIA 타이거즈, LG LG 트윈스, OB 두산 베어스, SK SSG 랜더스, LT 롯데 자이언츠, NC NC 다이노스, HH 한화 이글스, WO 키움 히어로즈. 별칭(기아, 쓱, 엘지, 키움, 랜더스 등)도 이 코드로 바꾼다.
- 비율 기록(타율, 출루율, 장타율, OPS, 득점권 타율, 평균자책점, WHIP, 승률) 순위와 상위 N명은 qualified = true(규정타석·규정이닝을 채운 선수)만 본다. 사용자가 "규정 상관없이", "전체"라고 하면 거르지 않는다.
- 쌓이는 기록(홈런, 안타, 타점, 도루, 볼넷, 삼진, 승, 세이브, 홀드, 탈삼진)의 순위, 개수, 합계는 qualified로 거르지 않는다.
- "N개 이상", "N개 넘긴", "N승 넘긴"은 >= N이다.
- 팀 기록(팀 승·패·승률, 팀 타율, 팀 평균자책점, 팀 득점·실점)은 standings에서 읽는다. 선수 표를 팀별로 묶어 계산하지 않는다.
- "정규시즌 순위", "정규시즌 N위"는 standings.win_rate 내림차순이다(N위는 ORDER BY win_rate DESC OFFSET N-1 LIMIT 1). standings.rank는 포스트시즌까지 반영한 최종 순위라서 정규시즌 순위와 다르다. "최종 순위"를 물으면 rank를 쓴다.
- 경기 결과를 셀 때는 games에서 status = 'FINISHED'인 경기만 센다. 시리즈를 말하지 않으면 series = 'REGULAR'(정규시즌)이다. 두 팀 맞대결은 홈·원정 두 경우를 OR로 함께 본다. series 조건은 games 표에만 있다.
- 경기 결과 목록은 game_date 순으로 정렬한다. "마지막 날", "첫날"처럼 하루를 묻으면 game_date = (SELECT max(game_date) ...)로 그날 경기를 모두 돌려준다.
- players 표의 등번호, 포지션, 생일, 키, 몸무게, 출신 학교는 공개된 선수 정보라 답할 수 있다.
- 선수가 지금 어느 팀인지는 players에서 읽는다. players의 팀은 최근 트레이드·FA 이적 공시까지 반영한 지금 소속이다.
- 트레이드, FA 계약, FA 보상선수, 방출, "어디로 갔어", "누구 데려왔어" 같은 선수 이동은 player_moves에서 읽고 announced_on 순으로 정렬한다. 방출은 move_type = '자유계약선수'다.
- player_moves에는 season_year가 없다. "이번 겨울", "이번 스토브리그", "이번 비시즌"은 announced_on >= '${baseSeason}-10-01'이다.
- 팀이 "데려온", "영입한" 선수는 to_team_code = 그 팀이고 from_team_code가 다른 팀(from_team_code IS DISTINCT FROM 그 팀)인 행이다. "떠난", "내보낸" 선수는 from_team_code = 그 팀이고 to_team_code가 다른 팀인 행이다. FA 계약에서 from_team_code와 to_team_code가 같으면 잔류, 다르면 이적이다.
- 선수 이름은 질문에 쓰인 글자를 그대로 옮겨 정확히 같은 이름(=)으로 찾는다. 한자나 영문으로 바꾸지 않는다.

# 예시 (질문 → 답)
최정 올해 타점 몇 개야?
\`\`\`sql
SELECT player_name, team_name, rbi FROM season_batting_stats WHERE season_year = ${baseSeason} AND player_name = '최정'
\`\`\`
올해 안타 1위 누구야?
\`\`\`sql
SELECT player_name, team_name, hits FROM season_batting_stats WHERE season_year = ${baseSeason} AND hits = (SELECT max(hits) FROM season_batting_stats WHERE season_year = ${baseSeason})
\`\`\`
장타율 제일 높은 타자는?
\`\`\`sql
SELECT player_name, team_name, slugging_pct FROM season_batting_stats WHERE season_year = ${baseSeason} AND qualified = true AND slugging_pct = (SELECT max(slugging_pct) FROM season_batting_stats WHERE season_year = ${baseSeason} AND qualified = true)
\`\`\`
NC 타자들 도루 다 합치면 몇 개야?
\`\`\`sql
SELECT sum(stolen_bases) AS "도루 합계" FROM season_batting_stats WHERE season_year = ${baseSeason} AND team_code = 'NC'
\`\`\`
롯데가 원정에서 진 정규시즌 경기 몇 번이야?
\`\`\`sql
SELECT count(*) AS "경기 수" FROM games WHERE season_year = ${baseSeason} AND series = 'REGULAR' AND status = 'FINISHED' AND away_team_code = 'LT' AND away_score < home_score
\`\`\`
두산 올해 몇 패 했어?
\`\`\`sql
SELECT team_name, losses FROM standings WHERE season_year = ${baseSeason} AND team_code = 'OB'
\`\`\`
홀드 제일 많이 한 투수는?
\`\`\`sql
SELECT player_name, team_name, holds FROM season_pitching_stats WHERE season_year = ${baseSeason} AND holds = (SELECT max(holds) FROM season_pitching_stats WHERE season_year = ${baseSeason})
\`\`\`
최정이랑 노시환 중에 타점 누가 더 많아?
\`\`\`sql
SELECT player_name, team_name, rbi FROM season_batting_stats WHERE season_year = ${baseSeason} AND player_name IN ('최정', '노시환') ORDER BY rbi DESC
\`\`\`
양의지 키 몇이야?
\`\`\`sql
SELECT name, team_name, height_cm FROM players WHERE name = '양의지'
\`\`\`
정규시즌 승률 상위 3팀 알려줘
\`\`\`sql
SELECT team_name, win_rate FROM standings WHERE season_year = ${baseSeason} ORDER BY win_rate DESC LIMIT 3
\`\`\`
${missingSeason}년 타점왕 누구야?
NO_RECORD
한화가 이번 겨울 트레이드로 데려온 선수는?
\`\`\`sql
SELECT announced_on, player_name, move_type, from_team_name, to_team_name FROM player_moves WHERE to_team_code = 'HH' AND move_type IN ('트레이드', '트레이드(웨이버)') AND announced_on >= '${baseSeason}-10-01' ORDER BY announced_on LIMIT 10
\`\`\`
양현종 월별 평균자책점 알려줘
OUT_OF_SCOPE
최형우 FA 계약 금액 얼마야?
OUT_OF_SCOPE

# 표
season_batting_stats — 시즌 타자 누적 기록(한 행 = 한 시즌·한 팀·한 선수)
  season_year smallint, team_code, team_name, player_name, qualified boolean(규정타석),
  batting_average 타율, games 경기, plate_appearances 타석, at_bats 타수, runs 득점, hits 안타,
  doubles 2루타, triples 3루타, home_runs 홈런, total_bases 루타, rbi 타점,
  sacrifice_hits 희생번트, sacrifice_flies 희생플라이, walks 볼넷, intentional_walks 고의4구,
  hit_by_pitch 사구, strikeouts 삼진, grounded_into_double_plays 병살타,
  slugging_pct 장타율, on_base_pct 출루율, ops OPS, scoring_position_avg 득점권 타율,
  stolen_bases 도루, caught_stealing 도루 실패
season_pitching_stats — 시즌 투수 누적 기록
  season_year, team_code, team_name, player_name, qualified boolean(규정이닝),
  era 평균자책점, games 경기, wins 승, losses 패, saves 세이브, holds 홀드, win_pct 승률,
  innings_pitched varchar 이닝('160.1'은 160⅓이닝, '160.2'는 160⅔이닝. 숫자로 비교하려면 split_part로 나눠 계산),
  hits_allowed 피안타, home_runs_allowed 피홈런, walks_allowed 볼넷, hit_by_pitch 사구,
  strikeouts_pitched 탈삼진, runs_allowed 실점, earned_runs 자책점, whip WHIP
standings — 시즌 팀 순위(한 행 = 한 시즌·한 팀, 정규시즌이 끝난 뒤 값. series 열이 없으니 "정규시즌" 질문도 series 조건 없이 쓴다)
  season_year, team_code, team_name, rank 최종 순위(포스트시즌 반영), games_played, wins, losses, draws,
  win_rate 승률, games_behind 승차, streak 연속 기록, last_10 최근 10경기, home_record 홈 성적, away_record 원정 성적,
  batting_average 팀 타율, era 팀 평균자책점, runs_scored 득점, runs_allowed 실점
games — 경기(한 행 = 한 경기)
  id, season_year, game_date date(한국 날짜), scheduled_at timestamptz, stadium 구장(잠실, 고척, 문학, 수원, 대전, 광주, 대구, 사직, 창원, 포항 등),
  home_team_code, home_team_name, away_team_code, away_team_name, home_score, away_score,
  status ('SCHEDULED','IN_PROGRESS','FINISHED','CANCELLED','POSTPONED'),
  series ('REGULAR' 정규시즌, 'WILDCARD' 와일드카드, 'SEMI_PLAYOFF' 준플레이오프, 'PLAYOFF' 플레이오프, 'KOREAN_SERIES' 한국시리즈),
  series_game_number 시리즈 몇 번째 경기, home_starter_pitcher, away_starter_pitcher(선발 투수, 비어 있는 경기가 많음)
players — 현재 소속 선수 명단(시즌 구분 없음, 최근 이적 공시까지 반영한 지금 팀 기준)
  id, team_code, team_name, name, position ('PITCHER','CATCHER','INFIELDER','OUTFIELDER'),
  back_number 등번호, birth_date 생일, height_cm 키, weight_kg 몸무게, school 출신 학교
player_moves — KBO 선수 이동 공시(한 행 = 공시 한 줄)
  announced_on date 공시일, move_type 종류('트레이드','트레이드(웨이버)','FA 계약','해외 복귀 FA 계약','FA 자격취득','FA 보상선수','2차 드래프트',
    '자유계약선수'(방출),'웨이버','임의해지','군보류','소속선수 추가 등록','치료·재활명단' 등), player_name, position('투수','포수','내야수','외야수'),
  team_code, team_name 공시한 팀, from_team_code, from_team_name 이전 팀, to_team_code, to_team_name 새 팀
    (이전·새 팀은 트레이드·FA 계약·FA 보상선수·2차 드래프트 행에만 있다), note 비고('두산→KT' 등)`;
}

/** 오류 문장이 너무 길면 모델 입력이 불어나므로 자른다. */
export const REPAIR_ERROR_MAX_CHARS = 300;

/**
 * 지시문의 "표" 절에 적은 표별 열. 없는 열 오류가 나면 그 열이 실제로 있는 표를 알려 주는 데 쓴다.
 * 지시문을 고치면 함께 고친다(sql-prompt.spec이 지시문에 모두 적혀 있는지 본다).
 */
export const PROMPT_TABLE_COLUMNS: Readonly<Record<string, readonly string[]>> =
  {
    season_batting_stats: [
      'season_year',
      'team_code',
      'team_name',
      'player_name',
      'qualified',
      'batting_average',
      'games',
      'plate_appearances',
      'at_bats',
      'runs',
      'hits',
      'doubles',
      'triples',
      'home_runs',
      'total_bases',
      'rbi',
      'sacrifice_hits',
      'sacrifice_flies',
      'walks',
      'intentional_walks',
      'hit_by_pitch',
      'strikeouts',
      'grounded_into_double_plays',
      'slugging_pct',
      'on_base_pct',
      'ops',
      'scoring_position_avg',
      'stolen_bases',
      'caught_stealing',
    ],
    season_pitching_stats: [
      'season_year',
      'team_code',
      'team_name',
      'player_name',
      'qualified',
      'era',
      'games',
      'wins',
      'losses',
      'saves',
      'holds',
      'win_pct',
      'innings_pitched',
      'hits_allowed',
      'home_runs_allowed',
      'walks_allowed',
      'hit_by_pitch',
      'strikeouts_pitched',
      'runs_allowed',
      'earned_runs',
      'whip',
    ],
    standings: [
      'season_year',
      'team_code',
      'team_name',
      'rank',
      'games_played',
      'wins',
      'losses',
      'draws',
      'win_rate',
      'games_behind',
      'streak',
      'last_10',
      'home_record',
      'away_record',
      'batting_average',
      'era',
      'runs_scored',
      'runs_allowed',
    ],
    games: [
      'id',
      'season_year',
      'game_date',
      'scheduled_at',
      'stadium',
      'home_team_code',
      'home_team_name',
      'away_team_code',
      'away_team_name',
      'home_score',
      'away_score',
      'status',
      'series',
      'series_game_number',
      'home_starter_pitcher',
      'away_starter_pitcher',
    ],
    players: [
      'id',
      'team_code',
      'team_name',
      'name',
      'position',
      'back_number',
      'birth_date',
      'height_cm',
      'weight_kg',
      'school',
    ],
    player_moves: [
      'announced_on',
      'move_type',
      'player_name',
      'position',
      'team_code',
      'team_name',
      'from_team_code',
      'from_team_name',
      'to_team_code',
      'to_team_name',
      'note',
    ],
  };

const PLAYER_STAT_TABLES = ['season_batting_stats', 'season_pitching_stats'];

/**
 * PostgreSQL의 없는 열 오류(`column "x" does not exist`, `column t.x does not exist`)면 그 열이 있는
 * 표와 직전 답이 쓴 표 중 그 열이 없는 표를 알려 준다. 7B 모델은 오류 문장만 받으면 같은 SQL을
 * 다시 내거나 OUT_OF_SCOPE로 답했다(2026-12-18 운영, players에서 batting_average를 찾음).
 */
export function missingColumnHint(error: string, previous = ''): string | null {
  const match =
    /column "?(?:[a-z_][a-z0-9_]*\.)?([a-z_][a-z0-9_]*)"? does not exist/i.exec(
      error,
    );
  if (!match) return null;
  const column = match[1].toLowerCase();
  const tables = Object.keys(PROMPT_TABLE_COLUMNS);
  const owners = tables.filter((t) => PROMPT_TABLE_COLUMNS[t].includes(column));
  if (owners.length === 0) {
    return `${column} 열은 어느 표에도 없다. 표 설명에 적힌 열 이름을 쓴다.`;
  }
  const used = new Set(
    [...previous.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_]*)/gi)].map((m) =>
      m[1].toLowerCase(),
    ),
  );
  const lacking = tables.filter((t) => used.has(t) && !owners.includes(t));
  const lines = [`${column} 열은 ${owners.join(', ')} 표에 있다.`];
  if (lacking.length > 0) lines[0] += ` ${lacking.join(', ')} 표에는 없다.`;
  if (owners.some((t) => PLAYER_STAT_TABLES.includes(t))) {
    lines.push('선수 기록 표의 선수 이름 열은 player_name이다.');
  }
  return lines.join('\n');
}

/**
 * 직전 답이 형식 검사나 DB 실행에서 막혔을 때 같은 모델에 보내는 다음 사용자 메시지.
 * 없는 열 오류면 그 열이 있는 표를 덧붙인다. 모델 비교 시험(eval/ask-record)도 같은 문장을 쓴다.
 */
export function buildRepairRequest(error: string, previous = ''): string {
  const reason = error
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, REPAIR_ERROR_MAX_CHARS);
  const hint = missingColumnHint(error, previous);
  return `방금 답을 실행하니 오류가 났다: ${reason}
표 설명에 적힌 표와 열만 써서 같은 질문에 출력 규칙대로 다시 답하라. 설명은 쓰지 않는다.${hint ? `\n${hint}` : ''}`;
}

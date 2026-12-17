/**
 * 첫 화면과 답 아래의 추천 질문. 앱 출시 없이 바꾸려고 서버에 둔다.
 * 추천 질문은 앱이 직접 권하는 질문이라 모델에 맡기지 않고 정해 둔 SQL로 답한다
 * (2026-12-17 앱 QA에서 7B가 "정규시즌 순위 알려줘"에 한 팀만 돌려줌).
 */
interface Suggestion {
  question: string;
  sql: (season: number) => string;
}

const SUGGESTIONS: readonly Suggestion[] = [
  {
    question: '올해 홈런 1위는 누구야?',
    sql: (s) =>
      `SELECT player_name, team_name, home_runs FROM season_batting_stats WHERE season_year = ${s} AND home_runs = (SELECT max(home_runs) FROM season_batting_stats WHERE season_year = ${s})`,
  },
  {
    question: '정규시즌 순위 알려줘',
    sql: (s) =>
      `SELECT team_name, win_rate, games_played, wins, losses, draws, games_behind FROM standings WHERE season_year = ${s} ORDER BY win_rate DESC, wins DESC LIMIT 10`,
  },
  {
    question: '타율 높은 타자 5명 알려줘',
    sql: (s) =>
      `SELECT player_name, team_name, batting_average FROM season_batting_stats WHERE season_year = ${s} AND qualified = true ORDER BY batting_average DESC LIMIT 5`,
  },
  {
    question: '세이브 제일 많이 한 투수는?',
    sql: (s) =>
      `SELECT player_name, team_name, saves FROM season_pitching_stats WHERE season_year = ${s} AND saves = (SELECT max(saves) FROM season_pitching_stats WHERE season_year = ${s})`,
  },
  {
    question: '한국시리즈 경기 결과 보여줘',
    sql: (s) =>
      `SELECT game_date, home_team_name, home_score, away_team_name, away_score FROM games WHERE season_year = ${s} AND series = 'KOREAN_SERIES' AND status = 'FINISHED' ORDER BY game_date LIMIT 10`,
  },
  {
    question: '도루 제일 많이 한 선수는?',
    sql: (s) =>
      `SELECT player_name, team_name, stolen_bases FROM season_batting_stats WHERE season_year = ${s} AND stolen_bases = (SELECT max(stolen_bases) FROM season_batting_stats WHERE season_year = ${s})`,
  },
];

export const ASK_RECORD_SUGGESTIONS: readonly string[] = SUGGESTIONS.map(
  (s) => s.question,
);

/** 추천 질문과 글자가 같으면(공백만 다른 것 포함) 정해 둔 SQL, 아니면 null. */
export function suggestionSql(question: string, season: number): string | null {
  const normalized = question.replace(/\s+/g, ' ').trim();
  const found = SUGGESTIONS.find((s) => s.question === normalized);
  return found ? found.sql(season) : null;
}

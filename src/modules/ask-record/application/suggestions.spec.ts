import { ASK_RECORD_SUGGESTIONS, suggestionSql } from './suggestions';
import { checkSql } from '../domain/sql-guard';

describe('suggestionSql', () => {
  it.each(ASK_RECORD_SUGGESTIONS)(
    '추천 질문 "%s"은 검사를 통과하는 정해 둔 SQL이 있다',
    (question) => {
      const sql = suggestionSql(question, 2026);
      expect(sql).not.toBeNull();
      expect(sql).toContain('season_year = 2026');
      expect(checkSql(sql ?? '').kind).toBe('sql');
    },
  );

  it('공백만 다르면 같은 질문으로 본다', () => {
    expect(suggestionSql('  정규시즌   순위 알려줘 ', 2026)).toBe(
      suggestionSql('정규시즌 순위 알려줘', 2026),
    );
  });

  it('추천 질문이 아니면 null', () => {
    expect(suggestionSql('정규시즌 순위 알려줘요', 2026)).toBeNull();
  });
});

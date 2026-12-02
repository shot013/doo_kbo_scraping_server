import {
  KBO_TRANSACTION_CATEGORY as C,
  PlayerTransaction,
} from './entities/player-transaction.entity';
import {
  findEligibility,
  parseTransferNote,
  resolveMovementPeriod,
  resolveSeasonEnd,
  resolveTargetSeasonYear,
  toPlayerMovements,
} from './player-movement-rules';

let nextId = 1;

/** KBO 표의 항목 이름 (2026-12 원본 그대로). */
const CATEGORY_NAMES: Record<number, string> = {
  [C.TRADE]: '트레이드',
  [C.FA_ELIGIBLE]: 'FA 자격취득',
  [C.REGISTRATION]: '소속선수 추가 등록',
  [C.REINSTATEMENT]: '임의해지 복귀',
  [C.REHAB]: '치료·재활명단',
  [C.FOREIGN_REHAB]: '재활선수(외국인 선수)',
};

function row(
  announcedOn: string,
  categoryCode: number,
  teamCode: string,
  playerName: string,
  position: string,
  note = '',
): PlayerTransaction {
  const at = new Date('2026-12-01T00:00:00Z');
  return new PlayerTransaction({
    id: nextId++,
    announcedOn,
    categoryCode,
    categoryName: CATEGORY_NAMES[categoryCode] ?? '',
    teamCode,
    playerName,
    position,
    note,
    createdAt: at,
    updatedAt: at,
  });
}

beforeEach(() => {
  nextId = 1;
});

describe('parseTransferNote', () => {
  it('비고의 보낸 구단과 지명권 설명을 읽는다', () => {
    expect(parseTransferNote('키움→롯데')).toEqual({
      fromTeamCode: 'WO',
      detail: null,
    });
    expect(parseTransferNote('2027 신인드래프트 3R, 삼성→NC')).toEqual({
      fromTeamCode: 'SS',
      detail: '2027 신인드래프트 3R',
    });
  });

  it('형식이 다르거나 모르는 구단이면 null', () => {
    expect(parseTransferNote('')).toEqual({ fromTeamCode: null, detail: null });
    expect(parseTransferNote('상무→롯데').fromTeamCode).toBeNull();
  });
});

describe('toPlayerMovements', () => {
  it('트레이드는 받은 구단 영입과 보낸 구단 이탈 두 항목이다', () => {
    const trade = row(
      '2026-11-20',
      C.TRADE,
      'LT',
      '임지열',
      '외야수',
      '키움→롯데',
    );

    expect(toPlayerMovements([trade], [])).toEqual([
      {
        id: '1-in',
        date: '2026-11-20',
        teamCode: 'LT',
        direction: 'in',
        type: 'trade',
        category: '트레이드',
        playerName: '임지열',
        position: '외야수',
        otherTeamCode: 'WO',
        major: true,
        counted: true,
        detail: null,
      },
      {
        id: '1-out',
        date: '2026-11-20',
        teamCode: 'WO',
        direction: 'out',
        type: 'trade',
        category: '트레이드',
        playerName: '임지열',
        position: '외야수',
        otherTeamCode: 'LT',
        major: true,
        counted: true,
        detail: null,
      },
    ]);
  });

  it('2차 드래프트·보상선수·트레이드(웨이버)도 트레이드처럼 바꾼다', () => {
    const rows = [
      row('2025-11-20', C.SECOND_DRAFT, 'HT', '이태양', '투수', '한화→KIA'),
      row('2026-01-29', C.FA_COMPENSATION, 'HH', '양수호', '투수', 'KIA→한화'),
      row('2026-07-01', C.TRADE_WAIVER, 'NC', '홍길동', '내야수', 'LG→NC'),
    ];

    expect(
      toPlayerMovements(rows, []).map((m) => [
        m.type,
        m.teamCode,
        m.direction,
        m.otherTeamCode,
      ]),
    ).toEqual([
      ['second_draft', 'HT', 'in', 'HH'],
      ['second_draft', 'HH', 'out', 'HT'],
      ['compensation', 'HH', 'in', 'HT'],
      ['compensation', 'HT', 'out', 'HH'],
      ['trade', 'NC', 'in', 'LG'],
      ['trade', 'LG', 'out', 'NC'],
    ]);
  });

  it('신인 지명권 트레이드는 이름을 바꾸고 설명을 붙인다', () => {
    const pick = row(
      '2025-11-25',
      C.TRADE,
      'NC',
      '신인',
      '지명권',
      '2027 신인드래프트 3R, 삼성→NC',
    );

    const [incoming, outgoing] = toPlayerMovements([pick], []);

    expect(incoming).toMatchObject({
      teamCode: 'NC',
      direction: 'in',
      playerName: '신인 지명권',
      position: '지명권',
      otherTeamCode: 'SS',
      detail: '2027 신인드래프트 3R',
    });
    expect(outgoing).toMatchObject({ teamCode: 'SS', direction: 'out' });
  });

  it('비고에서 보낸 구단을 읽지 못하면 영입 한 항목만 만든다', () => {
    const trade = row('2026-11-20', C.TRADE, 'LT', '홍길동', '투수', '');

    expect(toPlayerMovements([trade], [])).toEqual([
      expect.objectContaining({
        teamCode: 'LT',
        direction: 'in',
        otherTeamCode: null,
      }),
    ]);
  });

  it('방출·웨이버·임의해지·군보류는 주요 이동이 아닌 이탈이다', () => {
    const rows = [
      row('2026-11-30', C.FREE_AGENT_RELEASE, 'LG', 'a', '포수'),
      row('2026-10-12', C.WAIVER, 'SK', 'b', '투수'),
      row('2026-07-21', C.MILITARY_RESERVE_RELEASE, 'LT', 'c', '외야수'),
      row('2026-07-20', C.RELEASE_SUSPENDED, 'LT', 'd', '투수'),
      row('2026-11-05', C.VOLUNTARY_RETIRE, 'KT', 'e', '외야수'),
      row('2026-11-30', C.MILITARY_RESERVE, 'HH', 'f', '투수'),
    ];

    expect(
      toPlayerMovements(rows, []).map((m) => [
        m.type,
        m.direction,
        m.major,
        m.counted,
      ]),
    ).toEqual([
      ['release', 'out', false, true],
      ['release', 'out', false, true],
      ['release', 'out', false, true],
      ['release', 'out', false, true],
      ['voluntary_retire', 'out', false, true],
      ['military', 'out', false, true],
    ]);
  });

  it('소속선수 추가 등록과 임의해지 복귀는 수에 세는 영입이다', () => {
    const rows = [
      row(
        '2026-09-17',
        C.REGISTRATION,
        'HT',
        '박종혁',
        '내야수',
        '육성선수 말소',
      ),
      row(
        '2026-09-02',
        C.REINSTATEMENT,
        'LG',
        '고우석',
        '투수',
        '임의해지일:2024.2.14',
      ),
    ];

    expect(toPlayerMovements(rows, [])).toEqual([
      expect.objectContaining({
        id: '1-in',
        teamCode: 'HT',
        direction: 'in',
        type: 'registration',
        category: '소속선수 추가 등록',
        otherTeamCode: null,
        major: false,
        counted: true,
        detail: null,
      }),
      expect.objectContaining({
        id: '2-in',
        teamCode: 'LG',
        direction: 'in',
        type: 'reinstatement',
        category: '임의해지 복귀',
        major: false,
        counted: true,
      }),
    ]);
  });

  it('치료·재활명단과 외국인 재활선수는 수에 세지 않는 이탈이다', () => {
    const rows = [
      row('2026-10-20', C.REHAB, 'SS', '이승현', '투수', '10일'),
      row(
        '2026-09-08',
        C.FOREIGN_REHAB,
        'NC',
        '테일러',
        '투수',
        '9.14 클레빈저 대체 외국인선수 등록',
      ),
    ];

    expect(
      toPlayerMovements(rows, []).map((m) => [
        m.type,
        m.category,
        m.direction,
        m.major,
        m.counted,
      ]),
    ).toEqual([
      ['rehab', '치료·재활명단', 'out', false, false],
      ['rehab', '재활선수(외국인 선수)', 'out', false, false],
    ]);
  });

  it('FA 자격취득은 수에 세지 않는 방향 없는 항목이다', () => {
    const eligible = row('2026-11-16', C.FA_ELIGIBLE, 'SK', '문승원', '투수');

    expect(toPlayerMovements([eligible], [eligible])).toEqual([
      {
        id: '1-fa',
        date: '2026-11-16',
        teamCode: 'SK',
        direction: null,
        type: 'fa_eligible',
        category: 'FA 자격취득',
        playerName: '문승원',
        position: '투수',
        otherTeamCode: null,
        major: false,
        counted: false,
        detail: null,
      },
    ]);
  });

  it('FA 계약 팀이 자격취득 팀과 같으면 잔류 한 항목이다', () => {
    const eligible = row('2026-11-16', C.FA_ELIGIBLE, 'SK', '문승원', '투수');
    const contract = row('2026-11-30', C.FA_CONTRACT, 'SK', '문승원', '투수');

    expect(toPlayerMovements([contract], [eligible, contract])).toEqual([
      expect.objectContaining({
        id: '2-stay',
        teamCode: 'SK',
        direction: 'stay',
        type: 'fa',
        otherTeamCode: null,
        major: true,
      }),
    ]);
  });

  it('FA 계약 팀이 다르면 계약 구단 영입과 원 구단 이탈이다 (2025 박찬호 KIA→두산)', () => {
    const eligible = row('2025-11-08', C.FA_ELIGIBLE, 'HT', '박찬호', '내야수');
    const contract = row('2025-11-20', C.FA_CONTRACT, 'OB', '박찬호', '내야수');

    expect(
      toPlayerMovements([contract], [eligible]).map((m) => [
        m.id,
        m.teamCode,
        m.direction,
        m.otherTeamCode,
      ]),
    ).toEqual([
      ['2-in', 'OB', 'in', 'HT'],
      ['2-out', 'HT', 'out', 'OB'],
    ]);
  });

  it('해를 넘긴 FA 계약도 지난해 자격취득으로 판단한다', () => {
    const eligible = row('2025-11-08', C.FA_ELIGIBLE, 'HT', '조상우', '투수');
    const contract = row('2026-01-23', C.FA_CONTRACT, 'HT', '조상우', '투수');

    expect(toPlayerMovements([contract], [eligible])[0].direction).toBe('stay');
  });

  it('자격취득을 못 찾으면 방향 없이 계약 구단 한 항목이다', () => {
    const contract = row('2026-11-30', C.FA_CONTRACT, 'OB', '양의지', '포수');

    expect(toPlayerMovements([contract], [])).toEqual([
      expect.objectContaining({
        id: '1-fa',
        teamCode: 'OB',
        direction: null,
        type: 'fa',
        major: true,
      }),
    ]);
  });

  it('해외 복귀 FA는 자격취득이 없으면 영입이다', () => {
    const contract = row(
      '2026-12-10',
      C.OVERSEAS_FA_CONTRACT,
      'WO',
      '김선수',
      '내야수',
    );

    expect(toPlayerMovements([contract], [])[0]).toMatchObject({
      direction: 'in',
      type: 'fa',
    });
  });
});

describe('findEligibility', () => {
  it('동명이인이면 포지션이 같은 줄을, 그중 가장 최근 것을 고른다', () => {
    const pitcher = row('2025-11-08', C.FA_ELIGIBLE, 'OB', '최원준', '투수');
    const outfielderOld = row(
      '2024-11-08',
      C.FA_ELIGIBLE,
      'HT',
      '최원준',
      '외야수',
    );
    const outfielder = row(
      '2025-11-08',
      C.FA_ELIGIBLE,
      'NC',
      '최원준',
      '외야수',
    );
    const contract = row('2025-11-27', C.FA_CONTRACT, 'KT', '최원준', '외야수');

    expect(
      findEligibility(contract, [pitcher, outfielderOld, outfielder]),
    ).toBe(outfielder);
  });

  it('계약일 뒤의 자격취득과 너무 오래된 자격취득은 보지 않는다', () => {
    const later = row('2026-11-16', C.FA_ELIGIBLE, 'SK', '가', '투수');
    const tooOld = row('2024-01-01', C.FA_ELIGIBLE, 'SK', '가', '투수');
    const contract = row('2026-01-10', C.FA_CONTRACT, 'SK', '가', '투수');

    expect(findEligibility(contract, [later, tooOld])).toBeNull();
  });

  it('포지션이 다른 줄만 있으면 그 줄을 쓴다', () => {
    const eligible = row('2026-11-16', C.FA_ELIGIBLE, 'SK', '가', '내야수');
    const contract = row('2026-11-30', C.FA_CONTRACT, 'SK', '가', '외야수');

    expect(findEligibility(contract, [eligible])).toBe(eligible);
  });
});

describe('resolveSeasonEnd', () => {
  const ks = (
    gameDate: string,
    homeScore: number | null,
    awayScore: number | null,
  ) => ({
    gameDate,
    homeTeamCode: 'SS',
    awayTeamCode: 'KT',
    homeScore,
    awayScore,
  });

  it('한 팀이 4승을 채우면 마지막 경기일이다', () => {
    expect(
      resolveSeasonEnd([
        ks('2026-11-01', 3, 1),
        ks('2026-11-02', 2, 5),
        ks('2026-11-04', 1, 2),
        ks('2026-11-05', 4, 4),
        ks('2026-11-06', 0, 3),
        ks('2026-11-08', 1, 6),
      ]),
    ).toBe('2026-11-08');
  });

  it('아직 4승 팀이 없거나 경기가 없으면 null', () => {
    expect(
      resolveSeasonEnd([ks('2026-11-01', 3, 1), ks('2026-11-02', 3, 1)]),
    ).toBeNull();
    expect(resolveSeasonEnd([])).toBeNull();
  });

  it('점수가 없는 경기는 세지 않는다', () => {
    expect(
      resolveSeasonEnd([
        ks('2026-11-01', 1, 0),
        ks('2026-11-02', 1, 0),
        ks('2026-11-03', 1, 0),
        ks('2026-11-04', null, null),
      ]),
    ).toBeNull();
  });
});

describe('resolveMovementPeriod', () => {
  it('직전 시즌 마지막 경기 다음 날부터, 그 시즌이 끝나지 않았으면 끝이 없다', () => {
    expect(resolveMovementPeriod(2027, '2026-11-08', null)).toEqual({
      from: '2026-11-09',
      to: null,
    });
  });

  it('직전 시즌 끝을 모르면 직전 해 11월 1일부터, 끝난 시즌은 마지막 경기일까지', () => {
    expect(resolveMovementPeriod(2026, null, '2026-11-08')).toEqual({
      from: '2025-11-01',
      to: '2026-11-08',
    });
  });
});

describe('resolveTargetSeasonYear', () => {
  it('현재 시즌 한국시리즈가 끝난 다음 날부터 다음 시즌이다', () => {
    expect(resolveTargetSeasonYear(2026, '2026-11-08', '2026-11-08')).toBe(
      2026,
    );
    expect(resolveTargetSeasonYear(2026, '2026-11-08', '2026-11-09')).toBe(
      2027,
    );
  });

  it('현재 시즌이 아직 안 끝났으면 현재 시즌이다', () => {
    expect(resolveTargetSeasonYear(2027, null, '2027-07-01')).toBe(2027);
  });
});

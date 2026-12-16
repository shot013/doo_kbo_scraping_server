export interface SeasonBattingStatProps {
  id: number;
  seasonYear: number;
  teamCode: string;
  teamName: string;
  playerName: string;
  rank: number;
  qualified: boolean;
  battingAverage: string | null;
  games: number;
  plateAppearances: number;
  atBats: number;
  runs: number;
  hits: number;
  doubles: number;
  triples: number;
  homeRuns: number;
  totalBases: number;
  rbi: number;
  sacrificeHits: number;
  sacrificeFlies: number;
  walks: number | null;
  intentionalWalks: number | null;
  hitByPitch: number | null;
  strikeouts: number | null;
  groundedIntoDoublePlays: number | null;
  sluggingPct: string | null;
  onBasePct: string | null;
  ops: string | null;
  scoringPositionAvg: string | null;
  stolenBases: number | null;
  caughtStealing: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export class SeasonBattingStat {
  readonly id: number;
  readonly seasonYear: number;
  readonly teamCode: string;
  readonly teamName: string;
  readonly playerName: string;
  readonly rank: number;
  readonly qualified: boolean;
  readonly battingAverage: string;
  readonly games: number;
  readonly plateAppearances: number;
  readonly atBats: number;
  readonly runs: number;
  readonly hits: number;
  readonly doubles: number;
  readonly triples: number;
  readonly homeRuns: number;
  readonly totalBases: number;
  readonly rbi: number;
  readonly sacrificeHits: number;
  readonly sacrificeFlies: number;
  readonly walks: number | null;
  readonly intentionalWalks: number | null;
  readonly hitByPitch: number | null;
  readonly strikeouts: number | null;
  readonly groundedIntoDoublePlays: number | null;
  readonly sluggingPct: string | null;
  readonly onBasePct: string | null;
  readonly ops: string | null;
  readonly scoringPositionAvg: string | null;
  readonly stolenBases: number | null;
  readonly caughtStealing: number | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(props: SeasonBattingStatProps) {
    Object.assign(this, props);
  }
}

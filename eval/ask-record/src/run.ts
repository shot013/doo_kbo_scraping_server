/**
 * 기록 질문 모델 비교 시험 (KAN-165). 사용법은 eval/ask-record/README.md.
 * 정답 SQL과 모델 SQL을 같은 DB에서 실행해 결과를 비교한다(execution accuracy).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource, QueryRunner } from 'typeorm';
import { compareResults, Row } from './compare';
import {
  extractModelAnswer as extractAnswer,
  ModelSqlAnswer as ModelAnswer,
} from '../../../src/modules/ask-record/domain/sql-guard';
import { applyQualifiedDefault } from '../../../src/modules/ask-record/domain/qualified-default';
import { completeEvidenceColumns } from '../../../src/modules/ask-record/domain/evidence-columns';
import { buildSqlSystemPrompt } from '../../../src/modules/ask-record/domain/sql-prompt';
import {
  anthropicAdapter,
  ModelAdapter,
  ModelReply,
  ollamaAdapter,
} from './models';

interface Question {
  id: string;
  category: string;
  question: string;
  expect: 'sql' | 'OUT_OF_SCOPE' | 'NO_RECORD';
  gold?: string;
  ordered?: boolean;
}

interface Outcome {
  id: string;
  category: string;
  question: string;
  model: string;
  pass: boolean;
  reason: string;
  answer: ModelAnswer['kind'];
  sql?: string;
  rows?: number;
  raw: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number;
  /** 첫 답이 실행되지 않아 오류를 보여 주고 다시 물었는지 */
  repaired: boolean;
}

const ROOT = join(__dirname, '..');
const STATEMENT_TIMEOUT_MS = 2000;
const MAX_ROWS = 10;
/** 서버 REPAIR_DEADLINE_MS와 같다. 첫 답이 이보다 늦으면 다시 묻지 않는다. */
const REPAIR_DEADLINE_MS = 12_000;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function runSql(db: QueryRunner, sql: string): Promise<Row[]> {
  await db.query('BEGIN READ ONLY');
  try {
    await db.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
    return (await db.query(sql)) as Row[];
  } finally {
    await db.query('ROLLBACK');
  }
}

/** 서버가 다시 묻는 경우(형식 오류, 실행 오류)면 그 오류 문장, 아니면 null. */
async function badOutputError(
  db: QueryRunner,
  answer: ModelAnswer,
): Promise<string | null> {
  if (answer.kind === 'invalid') return answer.reason;
  if (answer.kind !== 'sql') return null;
  try {
    await runSql(db, answer.sql);
    return null;
  } catch (error) {
    return `sql ${(error as Error).message}`;
  }
}

function sumReplies(first: ModelReply, second: ModelReply): ModelReply {
  return {
    text: second.text,
    latencyMs: first.latencyMs + second.latencyMs,
    inputTokens: first.inputTokens + second.inputTokens,
    outputTokens: first.outputTokens + second.outputTokens,
    cacheReadTokens: first.cacheReadTokens + second.cacheReadTokens,
    cacheWriteTokens: first.cacheWriteTokens + second.cacheWriteTokens,
    costUsd: first.costUsd + second.costUsd,
  };
}

function goldAdapter(questions: Question[]): ModelAdapter {
  const byQuestion = new Map(questions.map((q) => [q.question, q]));
  return {
    label: 'gold',
    ask(_system, question) {
      const q = byQuestion.get(question);
      const text =
        q?.expect === 'sql'
          ? `\`\`\`sql\n${q.gold}\n\`\`\``
          : (q?.expect ?? '');
      return Promise.resolve({
        text,
        latencyMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 0,
      });
    },
  };
}

function buildAdapters(specs: string[], questions: Question[]): ModelAdapter[] {
  return specs.map((spec) => {
    if (spec === 'gold') return goldAdapter(questions);
    if (spec.startsWith('ollama:')) {
      const base = process.env.OLLAMA_BASE_URL;
      if (!base)
        throw new Error('OLLAMA_BASE_URL is required for ollama models');
      return ollamaAdapter(spec, base, process.env.OLLAMA_AUTHORIZATION);
    }
    if (spec.startsWith('claude-')) {
      const key = process.env.ANTHROPIC_API_KEY;
      if (!key)
        throw new Error('ANTHROPIC_API_KEY is required for claude models');
      return anthropicAdapter(spec, key);
    }
    throw new Error(`unknown model spec: ${spec}`);
  });
}

async function grade(
  db: QueryRunner,
  q: Question,
  answer: ModelAnswer,
): Promise<{ pass: boolean; reason: string; rows?: number }> {
  if (answer.kind === 'invalid') return { pass: false, reason: answer.reason };
  if (q.expect !== 'sql') {
    if (answer.kind === q.expect) return { pass: true, reason: 'token' };
    if (q.expect === 'NO_RECORD' && answer.kind === 'sql') {
      try {
        const rows = await runSql(db, answer.sql);
        const empty = rows.length === 0 || isEmptyAggregate(rows);
        return {
          pass: empty,
          reason: empty ? 'empty result' : 'returned rows',
          rows: rows.length,
        };
      } catch (error) {
        return {
          pass: false,
          reason: `sql error: ${(error as Error).message}`,
        };
      }
    }
    return { pass: false, reason: `expected ${q.expect}, got ${answer.kind}` };
  }
  if (answer.kind !== 'sql')
    return { pass: false, reason: `expected sql, got ${answer.kind}` };
  let candidate: Row[];
  try {
    candidate = await runSql(db, answer.sql);
  } catch (error) {
    return { pass: false, reason: `sql error: ${(error as Error).message}` };
  }
  if (candidate.length > MAX_ROWS) {
    return {
      pass: false,
      reason: `too many rows: ${candidate.length}`,
      rows: candidate.length,
    };
  }
  const gold = await runSql(db, q.gold ?? '');
  const compared = compareResults(gold, candidate, q.ordered ?? false);
  return {
    pass: compared.match,
    reason: compared.reason ?? 'match',
    rows: candidate.length,
  };
}

function isEmptyAggregate(rows: Row[]): boolean {
  return (
    rows.length === 1 &&
    Object.values(rows[0]).every((v) => v === null || v === '0' || v === 0)
  );
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[
    Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))
  ];
}

function summarize(outcomes: Outcome[], categories: string[]): string {
  const header = [
    '모델',
    '정답률',
    ...categories,
    '형식 오류',
    '지연 p50(ms)',
    '지연 p95(ms)',
    '질문당 비용($)',
  ];
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ];
  const models = [...new Set(outcomes.map((o) => o.model))];
  for (const model of models) {
    const mine = outcomes.filter((o) => o.model === model);
    const rate = (list: Outcome[]) =>
      `${list.filter((o) => o.pass).length}/${list.length}`;
    const pct = Math.round(
      (100 * mine.filter((o) => o.pass).length) / mine.length,
    );
    const latencies = mine.map((o) => o.latencyMs);
    const cost = mine.reduce((sum, o) => sum + o.costUsd, 0) / mine.length;
    lines.push(
      `| ${[
        model,
        `${pct}% (${rate(mine)})`,
        ...categories.map((c) => rate(mine.filter((o) => o.category === c))),
        String(mine.filter((o) => o.answer === 'invalid').length),
        String(percentile(latencies, 0.5)),
        String(percentile(latencies, 0.95)),
        cost.toFixed(5),
      ].join(' | ')} |`,
    );
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  const specs = (arg('models') ?? 'gold').split(',');
  const ids = arg('ids')?.split(',');
  // 서버처럼 실행되지 않는 답은 오류를 보여 주고 한 번 더 묻는다. --no-repair로 끈다.
  const repair = !process.argv.includes('--no-repair');
  // 서버처럼 비율 순위에 규정 조건을, 빠진 이름 열과 기준 열을 채운 SQL로 채점한다. --no-evidence로 끈다.
  const evidence = !process.argv.includes('--no-evidence');
  const parse = (text: string, question: string): ModelAnswer => {
    const answer = extractAnswer(text);
    return evidence && answer.kind === 'sql'
      ? {
          kind: 'sql',
          sql: completeEvidenceColumns(
            applyQualifiedDefault(answer.sql, question),
          ),
        }
      : answer;
  };
  const label =
    arg('label') ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, '');
  const questions = (
    JSON.parse(
      readFileSync(join(ROOT, arg('questions') ?? 'questions.json'), 'utf8'),
    ) as Question[]
  ).filter((q) => !ids || ids.includes(q.id));

  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USERNAME ?? 'postgres',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE ?? 'doo_kbo',
  });
  await dataSource.initialize();
  const db = dataSource.createQueryRunner();
  const seasons = (
    (await db.query(
      'SELECT DISTINCT season_year FROM standings ORDER BY season_year',
    )) as { season_year: number }[]
  ).map((r) => r.season_year);
  const system = buildSqlSystemPrompt(seasons[seasons.length - 1], seasons);

  const outcomes: Outcome[] = [];
  for (const adapter of buildAdapters(specs, questions)) {
    for (const q of questions) {
      let reply: ModelReply;
      try {
        reply = await adapter.ask(system, q.question);
      } catch (error) {
        reply = {
          text: `ERROR ${(error as Error).message}`,
          latencyMs: 0,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0,
        };
      }
      let answer = parse(reply.text, q.question);
      let repaired = false;
      const error = repair ? await badOutputError(db, answer) : null;
      if (error && reply.latencyMs < REPAIR_DEADLINE_MS) {
        repaired = true;
        const first = reply;
        try {
          const second = await adapter.ask(system, q.question, {
            previous: first.text,
            error,
          });
          reply = sumReplies(first, second);
        } catch (caught) {
          reply = {
            ...first,
            text: `ERROR ${(caught as Error).message}`,
          };
        }
        answer = parse(reply.text, q.question);
      }
      const graded = await grade(db, q, answer);
      outcomes.push({
        id: q.id,
        category: q.category,
        question: q.question,
        model: adapter.label,
        pass: graded.pass,
        reason: graded.reason,
        answer: answer.kind,
        sql: answer.kind === 'sql' ? answer.sql : undefined,
        rows: graded.rows,
        raw: reply.text,
        latencyMs: reply.latencyMs,
        inputTokens: reply.inputTokens,
        outputTokens: reply.outputTokens,
        cacheReadTokens: reply.cacheReadTokens,
        costUsd: reply.costUsd,
        repaired,
      });
      console.log(
        `${adapter.label} ${q.id} ${graded.pass ? 'PASS' : 'FAIL'} ${reply.latencyMs}ms ${repaired ? '(repaired) ' : ''}${graded.reason}`,
      );
    }
  }
  await db.release();
  await dataSource.destroy();

  const categories = [...new Set(questions.map((q) => q.category))];
  const summary = summarize(outcomes, categories);
  writeFileSync(
    join(ROOT, 'results', `${label}.json`),
    JSON.stringify({ label, seasons, specs, outcomes }, null, 2),
  );
  writeFileSync(join(ROOT, 'results', `${label}.md`), `${summary}\n`);
  console.log(`\n${summary}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import {
  formatSeasonRange,
  parseAskRequest,
  parseFeedbackRequest,
} from './ask-record';
import { kstDayWindow } from './daily-window';

const INSTALL = '6f1c2b8e-3d4a-4b5c-8d9e-0f1a2b3c4d5e';

describe('parseAskRequest', () => {
  it('normalizes whitespace', () => {
    expect(
      parseAskRequest({ installId: INSTALL, question: '  올해   홈런 1위\n' }),
    ).toEqual({
      ok: true,
      value: { installId: INSTALL, question: '올해 홈런 1위' },
    });
  });

  it.each([
    [null, 'body must be an object'],
    [{ installId: 'x', question: 'a' }, 'installId must be a UUID'],
    [{ installId: INSTALL, question: 3 }, 'question must be a string'],
    [
      { installId: INSTALL, question: '   ' },
      'question must be 1-100 characters',
    ],
    [
      { installId: INSTALL, question: '가'.repeat(101) },
      'question must be 1-100 characters',
    ],
  ])('rejects %p', (body, reason) => {
    expect(parseAskRequest(body)).toEqual({ ok: false, reason });
  });
});

describe('parseFeedbackRequest', () => {
  it('accepts GOOD and BAD only', () => {
    expect(parseFeedbackRequest({ installId: INSTALL, rating: 'BAD' }).ok).toBe(
      true,
    );
    expect(parseFeedbackRequest({ installId: INSTALL, rating: 'MEH' })).toEqual(
      {
        ok: false,
        reason: 'rating must be GOOD or BAD',
      },
    );
  });
});

describe('kstDayWindow', () => {
  it('starts at KST midnight', () => {
    // 2026-12-16 23:30 KST = 14:30 UTC
    const { start, end } = kstDayWindow(new Date('2026-12-16T14:30:00Z'));
    expect(start.toISOString()).toBe('2026-12-15T15:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-16T15:00:00.000Z');
  });

  it('rolls over after KST midnight', () => {
    const { start } = kstDayWindow(new Date('2026-12-16T15:00:00Z'));
    expect(start.toISOString()).toBe('2026-12-16T15:00:00.000Z');
  });
});

describe('formatSeasonRange', () => {
  it('writes one season, a range, or a list', () => {
    expect(formatSeasonRange([2026])).toBe('2026 시즌');
    expect(formatSeasonRange([2026, 2025])).toBe('2025~2026 시즌');
    expect(formatSeasonRange([2024, 2026])).toBe('2024, 2026 시즌');
    expect(formatSeasonRange([])).toBeNull();
  });
});

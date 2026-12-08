import { describe, expect, it } from 'vitest';
import { formatSchoolDateTime, resolveSchoolDateTime, utcOffsetLabel } from './school-time.js';

describe('school wall time', () => {
  it('formats and resolves the configured Shanghai school time', () => {
    expect(formatSchoolDateTime(new Date('2026-10-10T04:30:00.000Z'), 'Asia/Shanghai')).toBe('2026-10-10T12:30');
    expect(resolveSchoolDateTime('2026-10-10T12:30', 'Asia/Shanghai')).toEqual({ status: 'resolved', instants: ['2026-10-10T04:30:00.000Z'] });
  });

  it('rejects invalid and nonexistent wall times and distinguishes repeated offsets', () => {
    expect(resolveSchoolDateTime('2026-02-30T12:30', 'Asia/Shanghai')).toEqual({ status: 'invalid' });
    expect(resolveSchoolDateTime('2026-03-08T02:30', 'America/New_York')).toEqual({ status: 'nonexistent' });
    const repeated = resolveSchoolDateTime('2026-11-01T01:30', 'America/New_York');
    expect(repeated.status).toBe('resolved');
    if (repeated.status === 'resolved') {
      expect(repeated.instants).toEqual(['2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z']);
      expect(repeated.instants.map(instant => utcOffsetLabel(instant, 'America/New_York'))).toEqual(['UTC-04:00', 'UTC-05:00']);
    }
  });
});

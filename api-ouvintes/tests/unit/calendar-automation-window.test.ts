import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isCalendarAutomationWindow } from '../../src/services/calendar-automation-window.js';

describe('Calendar automation business window', () => {
  it.each([
    ['2026-12-21T12:14:59Z', false],
    ['2026-12-21T12:15:00Z', true],
    ['2026-12-21T15:30:59Z', true],
    ['2026-12-21T15:31:00Z', false],
    ['2026-12-25T12:15:00Z', true],
    ['2026-12-26T12:15:00Z', false],
    ['2026-12-27T12:15:00Z', false],
    ['2026-12-21T02:30:00Z', false],
  ])('%s => %s', (date, expected) => {
    expect(isCalendarAutomationWindow(new Date(date))).toBe(expected);
  });

  it('schedules exactly 40 calls per weekday, only inside the authorized window', () => {
    const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
    const matches = (field: string, value: number) => field.split(',').some(part => {
      const [range = '', step = '1'] = part.split('/');
      const [low = 0, high = low] = range === '*' ? [0, 59] : range.split('-').map(Number);
      return value >= low && value <= high && (value - low) % Number(step) === 0;
    });
    let count = 0;
    for (let day = 0; day < 7; day++) {
      for (let minute = 0; minute < 1440; minute++) {
        const date = new Date(Date.UTC(2026, 11, 20 + day, 0, minute));
        const calls = config.crons.filter((cron: { path: string; schedule: string }) => {
          expect(cron.path).toBe('/api/cron/calendar-polls');
          const [m = '', h = '', dom, month, dow = ''] = cron.schedule.split(' ');
          expect([dom, month]).toEqual(['*', '*']);
          return matches(m, date.getUTCMinutes()) && matches(h, date.getUTCHours()) && matches(dow, day);
        }).length;
        const expected = isCalendarAutomationWindow(date) && date.getUTCMinutes() % 5 === 0;
        expect(calls, date.toISOString()).toBe(expected ? 1 : 0);
        count += calls;
      }
    }
    expect(count).toBe(200);
  });
});

import { afterEach, expect, it, vi } from 'vitest';

const connect = vi.hoisted(() => vi.fn());
vi.mock('../../src/config/env.js', () => ({ env: {} }));
vi.mock('../../src/database/client.js', () => ({ pool: { connect } }));
vi.mock('../../src/services/authorization-service.js', () => ({}));
vi.mock('../../src/services/calendar-poll-sync.js', () => ({}));
import { runCalendarPollAutomationOnce } from '../../src/services/calendar-poll-automation.js';

afterEach(() => vi.useRealTimers());

it.each(['2026-12-21T12:14:59Z', '2026-12-21T15:31:00Z', '2026-12-26T13:00:00Z'])(
  'does not connect to Postgres outside the window: %s', async date => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(date));
    expect(await runCalendarPollAutomationOnce()).toMatchObject({ status: 'outside_window', sources: 0 });
    expect(connect).not.toHaveBeenCalled();
  },
);

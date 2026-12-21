import { describe, expect, it } from 'vitest';
import { validateTeamPreview, canSendTeamPreviewEmail } from '../../src/config/team-preview.js';

const valid = {
  enabled: true, environment: 'preview',
  databaseUrl: 'postgresql://test:placeholder@ep-flat-violet-bdl7699a-pooler.c-8.us-east-2.aws.neon.tech/radio88_team_preview',
  clerkSecret: 'sk_test_placeholder', calendarEnabled: false,
  publicBucket: 'radio88-feed-preview-public', privateBucket: 'radio88-feed-preview-private',
};
describe('team preview isolation', () => {
  it('accepts only the dedicated Preview target', () => expect(() => validateTeamPreview(valid)).not.toThrow());
  it.each([
    { environment: 'production' }, { databaseUrl: valid.databaseUrl.replace('ep-flat-violet-bdl7699a-pooler', 'production') },
    { databaseUrl: valid.databaseUrl.replace('radio88_team_preview', 'radio88_preview') },
    { clerkSecret: 'sk_live_placeholder' }, { calendarEnabled: true },
    { publicBucket: 'site-institucional' }, { privateBucket: 'production-private' },
  ])('rejects crossed configuration %j', change => expect(() => validateTeamPreview({ ...valid, ...change })).toThrow());
  it('does not change other environments when disabled', () => expect(() => validateTeamPreview({ ...valid, enabled: false, environment: 'production' })).not.toThrow());
  it('allows only nominal test recipients when enabled', () => {
    expect(canSendTeamPreviewEmail(true, 'otiagolac@gmail.com')).toBe(true);
    expect(canSendTeamPreviewEmail(true, 'unknown@example.com')).toBe(false);
    expect(canSendTeamPreviewEmail(false, 'unknown@example.com')).toBe(true);
  });
});

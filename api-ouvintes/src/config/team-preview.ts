interface TeamPreviewConfiguration {
  enabled: boolean;
  environment?: string;
  databaseUrl: string;
  clerkSecret?: string;
  calendarEnabled: boolean;
  publicBucket: string;
  privateBucket?: string;
}

export function validateTeamPreview(config: TeamPreviewConfiguration): void {
  if (!config.enabled) return;
  const database = new URL(config.databaseUrl);
  if (config.environment !== 'preview' ||
      database.hostname !== 'ep-flat-violet-bdl7699a-pooler.c-8.us-east-2.aws.neon.tech' ||
      database.pathname !== '/radio88_team_preview' ||
      !config.clerkSecret?.startsWith('sk_test_') || config.calendarEnabled ||
      config.publicBucket !== 'radio88-feed-preview-public' ||
      config.privateBucket !== 'radio88-feed-preview-private') {
    throw new Error('Team Preview requires the isolated Neon branch, Development identity, Preview storage and no official Calendar.');
  }
}

export function canSendTeamPreviewEmail(enabled: boolean, recipient: string): boolean {
  return !enabled || ['joaomvprog@gmail.com', 'otiagolac@gmail.com'].includes(recipient.trim().toLowerCase());
}

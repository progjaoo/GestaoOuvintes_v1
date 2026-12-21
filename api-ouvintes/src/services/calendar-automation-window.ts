const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo', weekday: 'short',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function isCalendarAutomationWindow(now = new Date()): boolean {
  const parts = clock.formatToParts(now);
  const value = (type: string) => parts.find(part => part.type === type)?.value;
  if (!['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(value('weekday') ?? '')) return false;
  const minute = Number(value('hour')) * 60 + Number(value('minute'));
  return minute >= 9 * 60 + 15 && minute <= 12 * 60 + 30;
}

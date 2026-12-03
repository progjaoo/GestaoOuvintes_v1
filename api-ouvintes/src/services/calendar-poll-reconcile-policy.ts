export type CalendarReconcileDecision = 'create' | 'refresh' | 'reschedule' | 'review' | 'preserve' | 'cancel';
export type CalendarLinkedPollState = 'draft' | 'scheduled' | 'published' | 'closed' | 'archived' | 'canceled' | null;

export interface CalendarReconcileInput {
  hasLink: boolean;
  eventCanceled: boolean;
  validPayload: boolean;
  pollState: CalendarLinkedPollState;
  hasResponses: boolean;
  manuallyChanged: boolean;
  targetEditionValid: boolean;
  sameProgram: boolean;
  future: boolean;
  contentChanged: boolean;
  editionChanged: boolean;
  targetEditionOccupied: boolean;
  externalState: 'active' | 'canceled' | 'review' | null;
}

export function decideCalendarReconciliation(input: CalendarReconcileInput): CalendarReconcileDecision {
  if (!input.hasLink) {
    if (input.eventCanceled) return 'preserve';
    return input.validPayload && input.targetEditionValid && !input.targetEditionOccupied ? 'create' : 'review';
  }

  if (['closed', 'canceled', 'archived'].includes(input.pollState ?? '')) return 'preserve';
  if (input.eventCanceled) return ['scheduled', 'published'].includes(input.pollState ?? '') ? 'cancel' : 'preserve';
  if (input.externalState === 'canceled') return 'preserve';
  if (input.externalState === 'review') return 'review';
  if (!input.validPayload || !input.targetEditionValid || !input.sameProgram) return 'review';
  if (input.pollState === 'published' || input.hasResponses || input.manuallyChanged) return 'review';
  if (input.pollState !== 'scheduled' || !input.future) return 'preserve';
  if (input.targetEditionOccupied) return 'review';
  if (input.editionChanged) return 'reschedule';
  if (input.contentChanged) return 'refresh';
  return 'preserve';
}

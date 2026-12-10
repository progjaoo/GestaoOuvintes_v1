import { describe, expect, it } from 'vitest';
import { isDesignSystemPreviewEnabled } from './design-system-preview';

describe('design system preview exposure', () => {
  it('accepts an explicit preview flag in a local Docker production build', () => {
    expect(isDesignSystemPreviewEnabled(false, 'true')).toBe(true);
  });
  it('requires an explicit true flag in development', () => {
    expect(isDesignSystemPreviewEnabled(true, undefined)).toBe(false);
    expect(isDesignSystemPreviewEnabled(true, 'false')).toBe(false);
    expect(isDesignSystemPreviewEnabled(true, 'TRUE')).toBe(false);
    expect(isDesignSystemPreviewEnabled(true, 'true')).toBe(true);
  });
  it('does not expose the preview when a normal build omits the flag', () => {
    expect(isDesignSystemPreviewEnabled(false, undefined)).toBe(false);
    expect(isDesignSystemPreviewEnabled(false, 'false')).toBe(false);
  });
});

/** Exposed only by an explicit build flag; normal/production builds omit it. */
export function isDesignSystemPreviewEnabled(_development: boolean, flag: string | undefined): boolean {
  return flag === 'true';
}

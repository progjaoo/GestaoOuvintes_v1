import { afterEach, beforeEach } from 'vitest';

// JSDOM does not load Tailwind's responsive stylesheet. Model the desktop branch
// so queries do not treat the duplicate mobile presentation as another record.
beforeEach(() => {
  const style = document.createElement('style');
  style.id = 'test-desktop-layout';
  style.textContent = '.md\\:hidden { display: none !important; } .hidden.md\\:block { display: block !important; }';
  document.head.append(style);
});
afterEach(() => document.getElementById('test-desktop-layout')?.remove());

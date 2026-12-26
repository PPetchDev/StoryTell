import type { Page } from '@playwright/test';

/**
 * A tap that falls close to the one before it, within 550 ms, on something else than was there, is a
 * hurried second tap and does nothing (lib/second-tap.ts). Playwright is that fast and does not see
 * it: wait this long before a tap that is meant.
 */
export const tapsCount = (page: Page): Promise<void> => page.waitForTimeout(600);

/**
 * Before a tap on something further down: the scroll by hand that brings it under the finger. That ends
 * the tap before it, so the next one counts at once (lib/second-tap.ts); Playwright's own scroll is a
 * script's, and leaves the spot held for what was there.
 */
export const scrollByHand = (page: Page): Promise<void> => page.mouse.wheel(0, 1);

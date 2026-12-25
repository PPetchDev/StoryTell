import type { Page } from '@playwright/test';

/**
 * A tap that falls close to the one before it, within 550 ms, on something else than was there, is a
 * hurried second tap and does nothing (lib/second-tap.ts). Playwright is that fast and does not see
 * it: wait this long before a tap that is meant.
 */
export const tapsCount = (page: Page): Promise<void> => page.waitForTimeout(600);

import type { Page } from '@playwright/test';

/** This device reads the Chat as bubbles (Settings, "Chat text"), for a test about each line's own bubble or round picture. Before the page opens. */
export async function readAsBubbles(page: Page): Promise<void> {
    await page.addInitScript(() => localStorage.setItem('storytell.threadText', 'bubbles'));
}

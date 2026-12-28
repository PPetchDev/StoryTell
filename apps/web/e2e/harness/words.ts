import { expect, Page } from '@playwright/test';

/** Where `words` stand on the page, by the text of the thread's Message, whatever elements they run across. */
const placeOf = (page: Page, messageId: number, words: string) =>
    page.evaluate(
        ([id, wanted]) => {
            const article = document.getElementById(`message-${id}`)!;
            const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
            const nodes: Text[] = [];
            let all = '';
            for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
                nodes.push(node);
                all += node.data;
            }
            const at = all.indexOf(wanted as string);
            if (at < 0) return null;
            const range = document.createRange();
            let before = 0;
            for (const node of nodes) {
                const end = before + node.data.length;
                if (at >= before && at < end) range.setStart(node, at - before);
                if (at + (wanted as string).length > before && at + (wanted as string).length <= end) range.setEnd(node, at + (wanted as string).length - before);
                before = end;
            }
            const { top, bottom } = range.getBoundingClientRect();
            const view = document.querySelector('[data-thread]')!.getBoundingClientRect();
            return { top: top - view.top, under: view.bottom - bottom, tall: article.getBoundingClientRect().height > view.height };
        },
        [messageId, words] as const,
    );

/** What is marked in the thread now. */
export const marked = (page: Page) => page.evaluate(() => [...(CSS.highlights.get('found-words') ?? [])].map(String).join('|'));

/** The words are in sight in the thread, clear of its edges, in a Message too long for the view, and they stay there. */
export async function expectWordsInSight(page: Page, messageId: number, words: string): Promise<void> {
    await expect.poll(async () => (await placeOf(page, messageId, words))?.tall).toBe(true);
    const first = (await placeOf(page, messageId, words))!;
    expect(first.top).toBeGreaterThan(40);
    expect(first.under).toBeGreaterThan(40);
    // What is round it is built and measured meanwhile.
    await page.waitForTimeout(1_200);
    expect(Math.abs((await placeOf(page, messageId, words))!.top - first.top)).toBeLessThan(1);
}

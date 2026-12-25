import { expect, Page } from '@playwright/test';

/** What the thread's blocks did while `watchBlocks` looked on, once a frame. */
export interface Watched {
    samples: number;
    blocks: number;
    /** The furthest a block already followed by another was from where it first stood in its reply, in px. */
    worst: number;
    worstAt: string;
    /** Since `window.heldFrom`: how far the thread scrolled, or its first visible block moved on the screen. */
    held: number;
    /** Frames in which a banner that had shown a figure or a place showed none. */
    blinks: number;
    fromEnd: number;
    /** The furthest the top bar, the thread's column or the composer moved or changed width, or a block of the reply moved, sideways, in px. */
    sideways: number;
    /** Every width the thread's column had, in px. */
    widths: number[];
}

/** What must be on the page to be watched at all: a selector that finds nothing would find nothing wrong either. */
const WATCHED = { bar: 'header:has([data-chat-door])', column: '[data-thread] > div', composer: 'footer:has(form[aria-label="Composer"])' };

/**
 * Watches the newest reply every frame: the top of each block (a banner, a paragraph, a line) from
 * the top of its own reply. The reply being written and the stored one count as the same reply, so
 * the moment one replaces the other is measured too.
 */
export async function watchBlocks(page: Page): Promise<void> {
    for (const [name, selector] of Object.entries(WATCHED)) await expect(page.locator(selector), `the ${name} to watch`).not.toHaveCount(0);
    await page.evaluate((watched) => {
        const state = { samples: 0, first: new Map<string, number>(), worst: 0, worstAt: '', held: 0, blinks: 0, scroll: null as number | null, anchor: null as { index: number; top: number } | null, pictured: new Set<string>(), edges: new Map<string, number>(), sideways: 0, widths: new Set<number>(), lost: new Set<string>(), stop: false };
        (window as unknown as { blocksWatched: typeof state }).blocksWatched = state;
        const look = () => {
            if (state.stop) return;
            requestAnimationFrame(look);
            const thread = document.querySelector<HTMLElement>('[data-thread]');
            const edge = (key: string, x: number) => {
                const was = state.edges.get(key);
                if (was === undefined) state.edges.set(key, x);
                else state.sideways = Math.max(state.sideways, Math.abs(x - was));
            };
            // Before the reply too: the page may move as its first line comes.
            for (const [key, selector] of Object.entries(watched)) {
                const element = document.querySelector(selector);
                if (!element) {
                    state.lost.add(key);
                    continue;
                }
                const box = element.getBoundingClientRect();
                edge(`${key} left`, box.left);
                edge(`${key} right`, box.right);
                if (key === 'column') state.widths.add(box.width);
            }
            const reply = [...document.querySelectorAll<HTMLElement>('[data-thread] article[aria-label="AI reply"]')].at(-1);
            const text = reply?.querySelector('[data-parts]');
            if (!thread || !reply || !text) return;
            state.samples++;
            const top = reply.getBoundingClientRect().top;
            const children = [...text.children] as HTMLElement[];
            children.forEach((child, index) => {
                // "@Nar" is a paragraph of narration until its colon is written, and then a line: another block.
                const kind = child.dataset.banner ? 'banner' : child.getAttribute('role') === 'group' ? 'speech' : 'narration';
                const parts: [string, HTMLElement][] = [[`${index} ${kind}`, child]];
                child.querySelectorAll<HTMLElement>('p').forEach((p, at) => parts.push([`${index} ${kind} p${at}`, p]));
                for (const [key, element] of parts) {
                    const y = element.getBoundingClientRect().top - top;
                    edge(key, element.getBoundingClientRect().left);
                    const was = state.first.get(key);
                    if (was === undefined) state.first.set(key, y);
                    else if (index < children.length - 1 && Math.abs(y - was) > state.worst) {
                        state.worst = Math.abs(y - was);
                        state.worstAt = `${key} ${was} -> ${y}`;
                    }
                }
                if (child.dataset.banner) {
                    for (const kind of ['figure', 'place']) {
                        const key = `${index} ${kind}`;
                        const shown = [...child.querySelectorAll<HTMLImageElement>(`[data-banner-picture="${kind}"]`)].some((image) => image.complete && image.naturalWidth > 0 && Number(getComputedStyle(image).opacity) > 0.02);
                        if (shown) state.pictured.add(key);
                        else if (state.pictured.has(key)) state.blinks++;
                    }
                }
            });
            if ((window as unknown as { heldFrom?: number }).heldFrom !== undefined) {
                const blocks = [...thread.querySelectorAll<HTMLElement>('[data-parts] > *')];
                if (state.scroll === null) {
                    const edge = thread.getBoundingClientRect().top;
                    const index = blocks.findIndex((block) => block.getBoundingClientRect().bottom > edge);
                    state.scroll = thread.scrollTop;
                    state.anchor = { index, top: blocks[index].getBoundingClientRect().top };
                } else {
                    state.held = Math.max(state.held, Math.abs(thread.scrollTop - state.scroll), Math.abs(blocks[state.anchor!.index].getBoundingClientRect().top - state.anchor!.top));
                }
            }
        };
        requestAnimationFrame(look);
    }, WATCHED);
}

export async function bannerJumps(page: Page): Promise<Watched> {
    const { lost, ...watched } = await page.evaluate(() => {
        const state = (window as unknown as { blocksWatched: { samples: number; first: Map<string, number>; worst: number; worstAt: string; held: number; blinks: number; sideways: number; widths: Set<number>; lost: Set<string>; stop: boolean } }).blocksWatched;
        state.stop = true;
        const thread = document.querySelector('[data-thread]')!;
        return { worstAt: state.worstAt, samples: state.samples, blocks: state.first.size, worst: state.worst, held: state.held, blinks: state.blinks, sideways: state.sideways, widths: [...state.widths], lost: [...state.lost], fromEnd: thread.scrollHeight - thread.scrollTop - thread.clientHeight };
    });
    expect(lost, 'on the page in every frame').toEqual([]);
    return watched;
}

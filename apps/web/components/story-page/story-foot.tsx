'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

import { PlayIcon } from '@/components/icons';
import { editHref, firstMissingLine } from '@/lib/home';
import type { Story } from '@/lib/story';
import { asIntroduced } from '@/lib/story-page';

/** The second choice beside the filled one: an accent outline. */
const OUTLINE = 'button border border-accent bg-transparent px-5 text-text disabled:border-line disabled:text-muted';

interface StoryFootProps {
    story: Story;
    /** The Chat Continue opens; null when none was played, or all are archived. */
    latestChatId: number | null;
    starting: boolean;
    /** Why a Chat could not be started. */
    error: string | null;
    onStart(): void;
    /** Beside the title on a wide screen; fixed at the foot of a phone's. */
    wide: boolean;
}

/** What to do with this Story: go on, start it, or finish writing it (brief step 3, section 6). */
export function StoryFoot({ wide, ...props }: StoryFootProps) {
    const foot = useRef<HTMLDivElement>(null);
    // The page leaves this much room at its end (bottom-nav.tsx).
    useEffect(() => {
        const node = foot.current;
        if (!node || wide) return;
        const root = document.documentElement;
        const measured = new ResizeObserver(() => root.style.setProperty('--page-foot', `${node.offsetHeight}px`));
        measured.observe(node);
        return () => {
            measured.disconnect();
            root.style.removeProperty('--page-foot');
        };
    }, [wide]);

    if (wide) {
        return (
            <div className="max-w-[30rem]" data-story-foot="">
                <Actions {...props} />
            </div>
        );
    }
    return (
        <div ref={foot} className="fixed inset-x-0 bottom-0 z-nav border-t border-line bg-bg px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]" data-story-foot="">
            <div className="mx-auto max-w-[38rem]">
                <Actions {...props} />
            </div>
        </div>
    );
}

function Actions({ story, latestChatId, starting, error, onStart }: Omit<StoryFootProps, 'wide'>) {
    const missing = asIntroduced(firstMissingLine(story) ?? '', story.characters);
    const start = (label: string, className: string) => (
        <button type="button" className={className} onClick={onStart} disabled={starting} aria-busy={starting || undefined}>
            {starting ? 'Starting…' : label}
        </button>
    );
    return (
        <>
            {error && (
                <p role="alert" className="mt-0 mb-2 text-md text-error-text">
                    {error}
                </p>
            )}
            {!story.playable ? (
                <>
                    {missing && <p className="mt-0 mb-2 text-md text-warning [overflow-wrap:anywhere]">{missing}</p>}
                    <Link href={editHref(story)} className="button w-full">
                        Finish the Story
                    </Link>
                </>
            ) : latestChatId !== null ? (
                <div className="flex gap-2.5">
                    <Link href={`/stories/${story.id}/chats/${latestChatId}`} className="button min-w-0 flex-1">
                        <PlayIcon size={18} className="flex-none" /> Continue
                    </Link>
                    {start('New Chat', `${OUTLINE} flex-none`)}
                </div>
            ) : (
                <>
                    <p className="mt-0 mb-2 text-md text-muted">
                        {/* One line on the narrowest phones, where two hid the title. */}
                        <span className="max-[359px]:hidden">Starts from the Opening. </span>
                        Each reply uses a little credit.
                    </p>
                    {start('Start the Story', 'button w-full')}
                </>
            )}
        </>
    );
}

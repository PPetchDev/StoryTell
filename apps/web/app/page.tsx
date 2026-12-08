'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ContinueRow } from '@/components/home/continue-row';
import { StoryGrid } from '@/components/home/story-grid';
import { StorySheet } from '@/components/home/story-sheet';
import { WelcomeTour } from '@/components/home/welcome-tour';
import { ChevronRightIcon } from '@/components/icons';
import { ErrorState, Loading } from '@/components/query-state';
import { newestPlayed } from '@/lib/home';
import { StorySummary } from '@/lib/story';
import { useTourSeen } from '@/lib/welcome-tour';

const ROW = [
    'flex min-h-14 max-w-[40rem] items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 text-text no-underline',
    '[-webkit-tap-highlight-color:transparent] hover:bg-surface-raised active:bg-surface-raised',
].join(' ');

/**
 * Home, the Play tab (brief home-make-me, section 5). The heading stays "Stories". One filled
 * button when there is a Chat to go back to (the Continue row); making a Story lives on Make.
 */
export default function HomePage() {
    const stories = useApiQuery<{ stories: StorySummary[] }>('/stories');
    const [openStory, setOpenStory] = useState<StorySummary | null>(null);
    const [tourClosed, setTourClosed] = useState(false);
    const tourSeen = useTourSeen();
    const closeSheet = useCallback(() => setOpenStory(null), []);
    const closeTour = useCallback(() => setTourClosed(true), []);
    const list = stories.status === 'ready' ? stories.data.stories : null;
    const continuable = list ? newestPlayed(list) : null;
    // First run: the list has loaded, nobody has played (no Chat exists), and it was not seen on this device.
    const neverPlayed = list !== null && list.every((story) => story.latestChat === null);
    const touring = neverPlayed && !tourSeen && !tourClosed;

    return (
        <main className="wide">
            <div className="page-header mb-1">
                <h1>Stories</h1>
            </div>
            <p className="muted mt-0 mb-4">{list?.length === 0 ? 'Nothing to play yet.' : 'Pick up where you stopped, or open a Story.'}</p>

            {stories.status === 'loading' && <Loading label="Loading Stories…" />}
            {stories.status === 'error' && <ErrorState title="Couldn't load your Stories." error={stories.error} onRetry={stories.retry} />}
            {list &&
                (list.length === 0 ? (
                    <section className="card max-w-[40rem]" aria-labelledby="first-story-heading">
                        <h2 id="first-story-heading">Make your first Story</h2>
                        <p className="mt-0">
                            Write one line about who, where and what is about to happen. The AI drafts the rest, and you can change
                            everything.
                        </p>
                        <Link href="/make" className="button w-full">
                            Make a Story
                        </Link>
                        <p className="mt-3 mb-0">
                            <Link href="/make" className="inline-flex min-h-11 items-center">
                                Or bring in a Character card
                            </Link>
                        </p>
                    </section>
                ) : (
                    <>
                        {continuable && <ContinueRow story={continuable} />}
                        <p className="muted mt-0 mb-3 text-md">Tap a Story to continue, start a new Chat, edit it or copy it.</p>
                        <StoryGrid stories={list} onOpen={(story) => setOpenStory(story)} />
                        <Link href="/gallery" className={`${ROW} mt-5`}>
                            <span className="flex min-w-0 flex-1 flex-col">
                                <strong>Pictures from your Chats</strong>
                                <span className="text-md text-muted">Snapshots you saved while playing.</span>
                            </span>
                            <ChevronRightIcon className="flex-none text-muted" />
                        </Link>
                    </>
                ))}
            {openStory && <StorySheet story={openStory} onClose={closeSheet} />}
            {touring && <WelcomeTour onClose={closeTour} />}
        </main>
    );
}

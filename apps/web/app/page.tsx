'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ContinueStory } from '@/components/home/continue-story';
import { FIND_FROM, FIND_ID, Finding, FindStories, NOTHING_SOUGHT, StoryGrid } from '@/components/home/story-grid';
import { WelcomeTour } from '@/components/home/welcome-tour';
import { ChevronRightIcon, SearchIcon } from '@/components/icons';
import { ErrorState, Loading } from '@/components/query-state';
import { newestPlayed } from '@/lib/home';
import { useReturnPlace } from '@/lib/page-return';
import { StorySummary } from '@/lib/story';
import { useTourSeen } from '@/lib/welcome-tour';

const ROW = [
    'flex min-h-14 max-w-[40rem] items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 text-text no-underline',
    '[-webkit-tap-highlight-color:transparent] hover:bg-surface-raised active:bg-surface-raised',
].join(' ');

/**
 * Home, the Play tab (brief 2026-12-24-app-rework-step-3-home-story-page, section 2). The heading
 * stays "Stories". One filled button when there is a Chat to go back to: Continue, on the Story
 * played last. A tap on any Story opens its Story page; making one lives on Make.
 */
export default function HomePage() {
    const stories = useApiQuery<{ stories: StorySummary[] }>('/stories');
    const [finding, setFinding] = useState<Finding | null>(null);
    const [tourClosed, setTourClosed] = useState(false);
    const tourSeen = useTourSeen();
    const closeTour = useCallback(() => setTourClosed(true), []);
    const list = stories.status === 'ready' ? stories.data.stories : null;
    useReturnPlace('/', list !== null);
    const continuable = list ? newestPlayed(list) : null;
    // First run: the list has loaded, nobody has played (no Chat exists), and it was not seen on this device.
    const neverPlayed = list !== null && list.every((story) => story.latestChat === null);
    const touring = neverPlayed && !tourSeen && !tourClosed;

    return (
        <main className="wide">
            <div className="page-header mb-1">
                <h1>Stories</h1>
                {list && list.length >= FIND_FROM && (
                    // A second tap closes it and forgets what it was set to.
                    <button
                        type="button"
                        className="bare-button press focus-ring -my-1 grid size-11 cursor-pointer place-items-center rounded-full text-text aria-expanded:bg-accent-soft"
                        aria-label="Find a Story"
                        title="Find a Story"
                        aria-expanded={finding !== null}
                        aria-controls={finding !== null ? FIND_ID : undefined}
                        onClick={() => setFinding(finding === null ? NOTHING_SOUGHT : null)}
                    >
                        <SearchIcon size={22} />
                    </button>
                )}
            </div>
            {finding && <FindStories finding={finding} onFinding={setFinding} />}
            {list?.length === 0 && <p className="muted mt-0 mb-4">Nothing to play yet.</p>}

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
                        {/* While Find is open every Story is in the list below, this one too. */}
                        {continuable && !finding && <ContinueStory story={continuable} />}
                        {(list.length > 1 || !continuable || finding) && (
                            <>
                                <p className="muted mt-0 mb-3 text-md">Tap a Story to see its cast and play.</p>
                                <StoryGrid stories={list} above={continuable?.id ?? null} finding={finding} onFinding={setFinding} />
                            </>
                        )}
                        <Link href="/gallery" className={`${ROW} mt-5`}>
                            <span className="flex min-w-0 flex-1 flex-col">
                                <strong>Pictures from your Chats</strong>
                                <span className="text-md text-muted">Snapshots you saved while playing.</span>
                            </span>
                            <ChevronRightIcon className="flex-none text-muted" />
                        </Link>
                    </>
                ))}
            {touring && <WelcomeTour onClose={closeTour} />}
        </main>
    );
}

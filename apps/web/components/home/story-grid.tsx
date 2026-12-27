'use client';

import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';

import { CoverPicture } from '@/components/home/cover-picture';
import { CheckIcon } from '@/components/icons';
import { type Slant, SlantedPicture } from '@/components/ink/ink';
import { firstMissingLine, playedAgo } from '@/lib/home';
import { StorySummary, storyTitle } from '@/lib/story';
import { storyPageHref } from '@/lib/story-page';
import { useSettled } from '@/lib/use-settled';

/** From this many Stories, Home offers Find: a search and the Draft / Playable filter (audit L17). */
export const FIND_FROM = 4;

type Show = 'all' | 'playable' | 'draft';

const SHOW: Array<{ value: Show; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'playable', label: 'Playable' },
    { value: 'draft', label: 'Drafts' },
];

const CARD = [
    'group flex w-full flex-col rounded-sm text-left text-text no-underline [-webkit-tap-highlight-color:transparent]',
    'focus-visible:outline-offset-8',
].join(' ');

/** One side of each Cover leans, away from the card beside it. */
const LEANS: readonly Slant[] = [{ bottomRightX: '7cqw' }, { topLeftX: '7cqw' }];

/** What to show: the chosen one is a yellow plate, the others keys. */
const FILTER = 'button button-quiet button-small relative min-h-[2.875rem] px-4.5 text-base';
const CHOSEN = 'ink-plate relative inline-flex min-h-[2.875rem] cursor-pointer items-center gap-1.5 px-4.5 font-semibold';

const stories = (count: number) => `${count} ${count === 1 ? 'Story' : 'Stories'}`;

/** What Find is set to; null while it is closed. */
export interface Finding {
    query: string;
    show: Show;
}
export const NOTHING_SOUGHT: Finding = { query: '', show: 'all' };

/** The search and the filter, under Home's heading once its icon is tapped (Nao, 2026-12-25). */
export function FindStories({ finding, onFinding }: { finding: Finding; onFinding(finding: Finding): void }) {
    const box = useRef<HTMLInputElement>(null);
    const searchId = useId();
    useEffect(() => box.current?.focus(), []);
    return (
        <div id={FIND_ID} role="search" aria-label="Find a Story" className="mb-4 flex flex-wrap items-end gap-x-5 gap-y-3.5">
            <div className="field my-0 min-w-0 flex-1 basis-56">
                <label htmlFor={searchId}>Search Stories</label>
                <input
                    ref={box}
                    id={searchId}
                    type="search"
                    className="ink-field"
                    enterKeyHint="search"
                    autoComplete="off"
                    value={finding.query}
                    onChange={(event) => onFinding({ ...finding, query: event.target.value })}
                />
            </div>
            <fieldset className="m-0 flex flex-wrap gap-2.5 border-0 p-0">
                <legend className="sr-only">Show</legend>
                {SHOW.map((option) => (
                    <label key={option.value} className={`${finding.show === option.value ? CHOSEN : FILTER} has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-accent`}>
                        {/* There, over the whole pill, but not seen: its colour and the tick say which is chosen. */}
                        <input type="radio" name={`${searchId}-show`} className="absolute inset-0 size-full cursor-pointer opacity-0" value={option.value} checked={finding.show === option.value} onChange={() => onFinding({ ...finding, show: option.value })} />
                        {finding.show === option.value && <CheckIcon size={16} strokeWidth={2.5} />}
                        {option.label}
                    </label>
                ))}
            </fieldset>
        </div>
    );
}

/** The panel's id, which its icon names. */
export const FIND_ID = 'find-a-story';

/**
 * Home's Stories as picture cards, two to a row on a phone (spec stories 47–51). While Find is open
 * every match shows, by title, Introduction and hook and by Draft or Playable (audit L17); else
 * `above`, the Story in the large Continue, is not shown twice.
 */
export function StoryGrid({ stories: all, above, finding, onFinding }: { stories: StorySummary[]; above: number | null; finding: Finding | null; onFinding(finding: Finding): void }) {
    const words = finding?.query.trim().toLowerCase() ?? '';
    const show = finding?.show ?? 'all';
    const shown = all.filter((story) =>
        finding === null
            ? story.id !== above
            : (show === 'all' || (show === 'playable') === story.playable) &&
              (words === '' || `${storyTitle(story)} ${story.introduction ?? ''} ${story.hook}`.toLowerCase().includes(words)),
    );
    const filtered = finding !== null && shown.length !== all.length;
    const summary = useSettled(filtered ? `${stories(shown.length)} of ${all.length}` : '');

    return (
        <>
            {/* Always there, so what it says is read when it changes. */}
            <p aria-live="polite" className={filtered ? 'mt-0 mb-3 text-sm text-muted' : 'sr-only'}>
                {summary}
            </p>
            {shown.length === 0 && finding !== null ? (
                <div className="ink-frame mx-[5px] mt-2 max-w-[40rem]">
                    <p className="mt-0 mb-3 font-story text-lg leading-[1.7]">No Stories match. Try other words, or show them all.</p>
                    <button type="button" className="button button-quiet" onClick={() => onFinding(NOTHING_SOUGHT)}>
                        Show all Stories
                    </button>
                </div>
            ) : (
                <ul className="m-0 grid list-none grid-cols-2 gap-x-3.5 gap-y-5 p-0 md:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] md:gap-x-5.5 md:gap-y-7 lg:grid-cols-4" aria-label="Stories">
                    {shown.map((story, index) => (
                        <li key={story.id}>
                            <StoryCard story={story} slant={LEANS[index % 2]} />
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}

function StoryCard({ story, slant }: { story: StorySummary; slant: Slant }) {
    // What it is about, in the author's words for the player; without them, the Setting's first sentence.
    const about = story.introduction?.trim() || story.hook;
    return (
        // Named by all it shows: the badge, the title, the hook and when it was last played. A name of the
        // title and badge alone left out words the card shows, which a voice user may say to press it
        // (docs/ui-audit-2026-11-16.md L1; WCAG 2.5.3).
        <Link href={storyPageHref(story.id)} className={CARD}>
            <SlantedPicture slant={slant} over="6px" className="relative mb-2.5 aspect-[3/4] w-full group-active:translate-y-1 [--line-thick:6px]">
                <CoverPicture story={story} moves className="size-full">
                    {!story.playable && (
                        <span className="absolute top-2.5 left-[calc(7%+0.5rem)] rounded-full bg-picture-badge px-2.5 text-sm font-semibold text-on-picture-warning">Draft</span>
                    )}
                </CoverPicture>
            </SlantedPicture>
            <strong className="text-[1.0625rem] leading-tight font-semibold [overflow-wrap:anywhere]">
                {storyTitle(story)}
            </strong>
            {about && (
                <span className="mt-0.5 line-clamp-2 text-[0.90625rem] leading-[1.4] text-muted [overflow-wrap:anywhere]">
                    {about}
                </span>
            )}
            {/* A Draft says what to do next, not only that it is a Draft (page 8). */}
            {!story.playable && firstMissingLine(story) && (
                <span className="mt-0.5 text-[0.90625rem] leading-snug font-semibold text-warning [overflow-wrap:anywhere]">{firstMissingLine(story)}</span>
            )}
            <span className="mt-0.5 text-sm text-muted">
                {story.lastPlayedAt ? `Played ${playedAgo(story.lastPlayedAt)}` : 'Not played yet'}
            </span>
        </Link>
    );
}

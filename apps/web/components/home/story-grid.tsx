'use client';

import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';

import { CoverPicture } from '@/components/home/cover-picture';
import { CheckIcon } from '@/components/icons';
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
    'flex w-full flex-col gap-1 rounded-lg text-left text-text no-underline [-webkit-tap-highlight-color:transparent]',
    'focus-visible:outline-offset-4',
].join(' ');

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
        <div id={FIND_ID} role="search" aria-label="Find a Story" className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-2">
            <div className="field my-0 min-w-0 flex-1 basis-56">
                <label htmlFor={searchId}>Search Stories</label>
                <input
                    ref={box}
                    id={searchId}
                    type="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    value={finding.query}
                    onChange={(event) => onFinding({ ...finding, query: event.target.value })}
                />
            </div>
            <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0">
                <legend className="sr-only">Show</legend>
                {SHOW.map((option) => (
                    <label key={option.value} className="chip chip-pick relative has-checked:border-accent-fill has-checked:bg-accent-fill has-checked:font-semibold has-checked:text-accent-text">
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
                <div className="notice flex flex-wrap items-center gap-3">
                    <p className="m-0 flex-1 basis-48">No Stories match. Try other words, or show them all.</p>
                    <button type="button" className="button button-quiet" onClick={() => onFinding(NOTHING_SOUGHT)}>
                        Show all Stories
                    </button>
                </div>
            ) : (
                <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-4 p-0 md:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] md:gap-x-5 md:gap-y-7" aria-label="Stories">
                    {shown.map((story) => (
                        <li key={story.id}>
                            <StoryCard story={story} />
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}

function StoryCard({ story }: { story: StorySummary }) {
    // What it is about, in the author's words for the player; without them, the Setting's first sentence.
    const about = story.introduction?.trim() || story.hook;
    return (
        // Named by all it shows: the badge, the title, the hook and when it was last played. A name of the
        // title and badge alone left out words the card shows, which a voice user may say to press it
        // (docs/ui-audit-2026-11-16.md L1; WCAG 2.5.3).
        <Link href={storyPageHref(story.id)} className={CARD}>
            <CoverPicture story={story} className="mb-1 aspect-[3/4] w-full rounded-lg">
                {!story.playable && (
                    <span
                        className="absolute top-2 left-2 rounded-full bg-picture-badge px-2 text-xs font-bold text-on-picture-warning"
                    >
                        Draft
                    </span>
                )}
            </CoverPicture>
            <strong className="font-story text-base leading-snug font-semibold [overflow-wrap:anywhere]">
                {storyTitle(story)}
            </strong>
            {about && (
                <span className="line-clamp-2 text-sm leading-snug text-muted">
                    {about}
                </span>
            )}
            {/* A Draft says what to do next, not only that it is a Draft (page 8). */}
            {!story.playable && firstMissingLine(story) && (
                <span className="text-sm leading-snug font-semibold text-warning [overflow-wrap:anywhere]">{firstMissingLine(story)}</span>
            )}
            <span className="text-xs text-muted">
                {story.lastPlayedAt ? `Played ${playedAgo(story.lastPlayedAt)}` : 'Not played yet'}
            </span>
        </Link>
    );
}

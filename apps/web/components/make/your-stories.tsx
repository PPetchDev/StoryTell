'use client';

import Link from 'next/link';

import { CoverPicture } from '@/components/home/cover-picture';
import { ChevronRightIcon } from '@/components/icons';
import { ErrorState, Loading } from '@/components/query-state';
import { ApiError } from '@/lib/api';
import { stillToFillIn } from '@/lib/home';
import { StorySummary, storyTitle } from '@/lib/story';

type Query =
    | { status: 'loading' }
    | { status: 'error'; error: ApiError | Error; retry(): void }
    | { status: 'ready'; data: { stories: StorySummary[] } };

const ROW = [
    'flex min-h-16 items-center gap-3 rounded-xl border border-line bg-surface p-2 text-text no-underline',
    '[-webkit-tap-highlight-color:transparent] hover:bg-surface-raised active:bg-surface-raised',
].join(' ');

/** The Make page's list (brief home-make-me, 6.2): one row per Story, each opening the Story editor. */
export function YourStories({ stories }: { stories: Query }) {
    return (
        <section aria-labelledby="your-stories-heading" className="mt-6">
            <h2 id="your-stories-heading" className="mb-1">
                Your Stories
            </h2>
            <p className="muted mt-0 mb-3 text-md">Open one to edit it.</p>
            {stories.status === 'loading' && <Loading label="Loading Stories…" />}
            {stories.status === 'error' && <ErrorState title="Couldn't load your Stories." error={stories.error} onRetry={stories.retry} />}
            {stories.status === 'ready' &&
                (stories.data.stories.length === 0 ? (
                    <p className="muted">No Stories yet. Your new Story will show here.</p>
                ) : (
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {stories.data.stories.map((story) => (
                            <li key={story.id}>
                                <Link href={`/stories/${story.id}`} className={ROW}>
                                    <CoverPicture story={story} className="size-12 flex-none rounded-md" />
                                    <span className="flex min-w-0 flex-1 flex-col">
                                        <strong className="line-clamp-2 [overflow-wrap:anywhere]">{storyTitle(story)}</strong>
                                        <span className={`text-sm ${story.playable ? 'text-muted' : 'text-warning'}`}>
                                            {story.playable ? 'Ready to play' : stillToFillIn(story.missing.length)}
                                        </span>
                                    </span>
                                    <ChevronRightIcon className="flex-none text-muted" />
                                </Link>
                            </li>
                        ))}
                    </ul>
                ))}
        </section>
    );
}

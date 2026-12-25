import Link from 'next/link';

import { CoverPicture } from '@/components/home/cover-picture';
import { PlayIcon } from '@/components/icons';
import { ContinuableStory, playedAgo } from '@/lib/home';
import { storyTitle } from '@/lib/story';
import { storyPageHref } from '@/lib/story-page';

/**
 * The Story played last, at the top of Home (brief step 3, section 2): Continue opens its newest
 * Chat in one tap; the picture and the title open its Story page.
 */
export function ContinueStory({ story }: { story: ContinuableStory }) {
    const { sceneName } = story.latestChat;
    const ago = playedAgo(story.lastPlayedAt);
    return (
        // As wide as a phone's at most, so the button is not ~1,100px long on a desktop (audit Low, Desktop).
        <section aria-label="Last played" className="mb-6 max-w-[40rem] overflow-hidden rounded-2xl border border-line bg-surface">
            <Link href={storyPageHref(story.id)} className="block text-text no-underline [-webkit-tap-highlight-color:transparent] focus-ring-inset">
                <CoverPicture story={story} large className="aspect-[10/7] md:aspect-auto md:h-[280px]" />
                <span className="block px-4 pt-3">
                    <strong className="line-clamp-2 font-story text-xl leading-tight font-semibold [overflow-wrap:anywhere]">{storyTitle(story)}</strong>
                    <span className="mt-0.5 line-clamp-2 text-md text-muted">{sceneName ? `${sceneName}, played ${ago}` : `Played ${ago}`}</span>
                </span>
            </Link>
            <div className="px-4 pt-3 pb-4">
                <Link href={`/stories/${story.id}/chats/${story.latestChat.id}`} className="button w-full">
                    <PlayIcon size={18} /> Continue
                </Link>
            </div>
        </section>
    );
}

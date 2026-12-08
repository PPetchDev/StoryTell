'use client';

import { useApiQuery } from '@/components/connection';
import { NewStoryForm } from '@/components/make/new-story-form';
import { YourStories } from '@/components/make/your-stories';
import { StorySummary } from '@/lib/story';

/** Make (brief home-make-me, section 6): the New Story form, then the Stories to open and edit. */
export default function MakePage() {
    const stories = useApiQuery<{ stories: StorySummary[] }>('/stories');
    return (
        <main className="max-w-[36rem]">
            <div className="page-header mb-1">
                <h1>Make</h1>
            </div>
            <p className="muted mt-0 mb-4">Make a Story to play. Write an idea, or start empty.</p>
            <NewStoryForm onMadeAfterCancel={stories.retry} />
            <YourStories stories={stories} />
        </main>
    );
}

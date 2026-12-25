'use client';

import { Suspense, use } from 'react';

import { StoryPage, StoryPageLoading } from '@/components/story-page/story-page';

/** The Story page (CONTEXT.md, "Story page"). `/stories/{id}` itself stays the editor. */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const storyId = Number(id);
    return (
        <Suspense fallback={<StoryPageLoading storyId={storyId} />}>
            <StoryPage key={storyId} storyId={storyId} />
        </Suspense>
    );
}

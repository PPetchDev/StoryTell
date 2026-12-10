'use client';

import { use } from 'react';

import { StoryMap } from '@/components/map/map-screen';

/** The Map of a Story (CONTEXT.md, "Map"). `?chat=` is the Chat it was opened from. */
export default function MapPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ chat?: string }> }) {
    const { id } = use(params);
    const { chat } = use(searchParams);
    return <StoryMap storyId={id} chatId={chat && /^\d+$/.test(chat) ? chat : null} />;
}

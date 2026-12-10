'use client';

import { use } from 'react';

import { RoomScreen } from '@/components/map/room-screen';

/** The Room of a Place, opened from a Chat's Map. `?from=` is the Place the owner just walked through a door from. */
export default function RoomPage({ params, searchParams }: { params: Promise<{ id: string; chatId: string; placeId: string }>; searchParams: Promise<{ from?: string }> }) {
    const { id, chatId, placeId } = use(params);
    const { from } = use(searchParams);
    const digits = /^\d+$/;
    if (!digits.test(id) || !digits.test(chatId) || !digits.test(placeId)) return <p role="alert">This Place isn&apos;t here any more.</p>;
    return <RoomScreen storyId={id} chatId={chatId} placeId={placeId} from={from && digits.test(from) ? Number(from) : null} />;
}

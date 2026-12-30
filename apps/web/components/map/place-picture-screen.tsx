'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ChevronLeftIcon, CloseIcon } from '@/components/icons';
import { leaving } from '@/components/map/painted/leaving';
import { NoWays, wayBack, Ways, WhoIsHere } from '@/components/map/ways';
import { Sheet } from '@/components/sheet/sheet';
import type { Chat } from '@/lib/chat';
import { hereNames, placePictureUrl } from '@/lib/map';
import { lightOf } from '@/lib/painted-room';
import type { Places } from '@/lib/places';
import { mapHref, RoomDoorData, roomHref, RoomsList, RoomView } from '@/lib/room';
import { shortNames } from '@/lib/short-name';
import { firstWay, pictureInLight, towardsStory, waysOf, whereTheStoryIs } from '@/lib/world-map';

// A Place nobody has laid out or painted yet (brief 2026-12-30-world-map-brief, section 6): its picture on the whole
// screen, who is there, and the way on. There is no floor to walk on, so nothing is saved.

const PLATE = 'rounded-md border border-painted-line bg-painted-plate text-on-picture-text';
const RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-painted-name';
const PICTURE_WIDTH = 1280;

export function PlacePictureScreen({ storyId, chatId, view, rooms, places }: { storyId: string; chatId: string; view: RoomView; rooms: RoomsList; places: Places }) {
    const router = useRouter();
    const chat = useApiQuery<Chat>(`/stories/${storyId}/chats/${chatId}`);
    const [listOpen, setListOpen] = useState(false);
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const [note, setNote] = useState('');
    const { id, name } = view.place;
    const current = view.currentPlaceId;

    useEffect(() => window.history.replaceState(null, '', roomHref(storyId, chatId, id)), [chatId, id, storyId]);

    const openById = new Map(rooms.places.map((one) => [one.id, one.open]));
    const doors = (view.room?.doors ?? []).map((door: RoomDoorData) => ({ ...door, open: openById.get(door.toPlaceId) ?? false }));
    const ways = waysOf(id, doors, { places: places.places, rooms: rooms.places, current });
    const back = wayBack(storyId, chatId, id, places);
    const where = whereTheStoryIs(places.places, id, current);

    // On towards the story, by a door or into what lies inside; else the big Place; else the first open door.
    const rows = [...ways.inside, ...ways.out].filter((row) => row.open);
    const towards = towardsStory(places.places, id, current).flatMap((one) => rows.find((row) => row.placeId === one) ?? []);
    const first = firstWay(doors, []);
    const on = towards[0] ?? rows.find((row) => row.placeId === back.bigger?.id) ?? rows.find((row) => row.placeId === first?.toPlaceId) ?? rows[0] ?? null;

    /** The page they go to starts with the words this one ends on. */
    const leave = (to: { placeId: number; name: string }) => {
        leaving.through = { from: id, toPlaceId: to.placeId, to: to.name };
    };
    const go = (to: { placeId: number; name: string }) => {
        leave(to);
        router.replace(roomHref(storyId, chatId, to.placeId, id));
    };

    // The light is the Chat's; until it is known no picture is asked for, so none is asked for twice.
    const light = chat.status === 'ready' && chat.data.timeOfDay ? lightOf(chat.data.timeOfDay) : 'day';
    const url = chat.status === 'loading' ? null : placePictureUrl(pictureInLight(places.places.find((place) => place.id === id)?.pictures, light), PICTURE_WIDTH);

    const called = shortNames(view.characters.map((one) => ({ id: one.characterId, name: one.name })));
    const names = view.characters.map((one) => called.get(one.characterId) ?? one.name);
    const here = current === id ? `The story is here${names.length > 0 ? `, with ${hereNames(names)}` : ''}.` : names.length > 0 ? `Here now: ${hereNames(names)}.` : null;

    return (
        // Fills the page as a painted Room does, so the bar at the bottom makes way for it too.
        <main data-painted-room="" data-place-picture="" className="fixed inset-0 left-(--rail-width) isolate z-raised m-0 max-w-none overflow-hidden bg-bg font-sans text-on-picture-text">
            {url && url !== failedUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt="" draggable={false} className="absolute inset-0 size-full max-w-none object-cover" onError={() => setFailedUrl(url)} />
            )}
            <header className="absolute inset-x-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-popover flex items-start gap-2 max-lg:pl-[env(safe-area-inset-left)] max-lg:pr-[env(safe-area-inset-right)]">
                <Link href={mapHref(storyId, chatId)} aria-label="Close" className={`${PLATE} ${RING} press order-3 hidden size-[3.25rem] flex-none place-items-center lg:grid`}>
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
                <div className={`${PLATE} order-1 flex min-h-[3.25rem] min-w-0 items-center max-lg:pr-4 lg:px-4`}>
                    <Link href={back.href} aria-label={back.words} className={`press ${RING} grid size-11 flex-none place-items-center rounded-md text-on-picture-text lg:hidden`} onClick={() => back.bigger && leave({ placeId: back.bigger.id, name: back.bigger.name })}>
                        <ChevronLeftIcon size={22} strokeWidth={2} />
                    </Link>
                    <div className="min-w-0 py-1">
                        <h1 className="m-0 line-clamp-2 text-lg leading-tight font-semibold not-italic [overflow-wrap:anywhere]">{name}</h1>
                        {where && <p data-story-chip="" className="m-0 line-clamp-2 text-xs leading-snug text-painted-muted [overflow-wrap:anywhere]">{where}</p>}
                    </div>
                </div>
                <button type="button" aria-haspopup="dialog" className={`${PLATE} ${RING} press order-2 ml-auto min-h-[3.25rem] flex-none cursor-pointer px-3.5 text-md font-semibold`} onClick={() => setListOpen(true)}>
                    In this Place
                </button>
            </header>

            <section aria-label={name} data-place-panel="" className={`${PLATE} picture-keys absolute bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-1/2 flex max-h-[60%] w-[calc(100%-1.5rem)] max-w-[480px] -translate-x-1/2 flex-col gap-3 overflow-y-auto px-4.5 py-4`}>
                <div className="grid gap-1.5">
                    <h2 className="m-0 text-lg leading-tight font-semibold not-italic [overflow-wrap:anywhere]">{name}</h2>
                    <p className="m-0 text-md">You can look at this Place. Walking around in it comes later.</p>
                    {here && <p className="m-0 text-md [overflow-wrap:anywhere]">{here}</p>}
                </div>
                <div className="grid gap-2">
                    {on && (
                        <button type="button" className="button !m-0 min-h-11 w-full [overflow-wrap:anywhere]" onClick={() => go(on)}>
                            Go to {on.name}
                        </button>
                    )}
                    <Link href={current === id ? `/stories/${storyId}/chats/${chatId}` : mapHref(storyId, chatId)} className="button button-quiet !m-0 min-h-11 w-full">
                        {current === id ? 'Back to the story' : 'Back to the World Map'}
                    </Link>
                </div>
            </section>
            <p role="status" aria-live="polite" className="sr-only" data-live="">
                {note}
            </p>

            {listOpen && (
                <Sheet label="In this Place" title="In this Place" onClose={() => setListOpen(false)}>
                    <div className="pb-2">
                        <WhoIsHere characters={view.characters} />
                        <Ways name={name} ways={ways} heading="h3" onGo={go} say={setNote} />
                        {ways.inside.length + ways.out.length === 0 && <NoWays href={back.href} words={back.words} />}
                    </div>
                </Sheet>
            )}
        </main>
    );
}

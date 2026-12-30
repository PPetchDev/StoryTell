'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReactNode, useEffect, useRef, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ChevronLeftIcon, CloseIcon, LockIcon } from '@/components/icons';
import { CharacterBadge, MoreBadge } from '@/components/map/character-badge';
import { Locator, MapView as PanView, useMapWindow } from '@/components/map/map-window';
import { ClosedTap, MapNote, PaintedMap, PaintedSpot } from '@/components/map/painted-map';
import { StoryTerrain } from '@/components/map/terrain-layer';
import { PlaceCell, PlaceDisc } from '@/components/map/place-cell';
import { ClosedDot, PlaceDot } from '@/components/map/place-dot';
import { CharacterSheet, CharactersSheet, PlaceSheet } from '@/components/map/place-sheet';
import { edgeStyle, isPlaced } from '@/lib/arrange';
import { apiFetch } from '@/lib/api';
import { Chat, shownCast } from '@/lib/chat';
import { currentPlace, MAP_BADGES_SHOWN, MapView, MAP_PICTURE_WIDTH, metPictures, placePicturePath, placePictureUrl, setMapView, setPaintedMapView, useMapView, usePaintedMapView } from '@/lib/map';
import { chatPlacesPath, Place, Places } from '@/lib/places';
import { lightOf } from '@/lib/painted-room';
import { mapHref, roomHref, RoomsList, roomsPath } from '@/lib/room';
import { LatestChat, Story, StorySummary, storyTitle } from '@/lib/story';
import { storyPageHref } from '@/lib/story-page';
import { biggerOf, bigPlaces, listOrder, openlyShown } from '@/lib/world-map';

// The World Map (CONTEXT.md, "World Map"; brief 2026-12-10-story-map-step-1): the big Places of a Story on one page,
// the Chat's current Place marked, the Characters in the story shown there. Look only.

/** A quiet dot grid behind the Map: a background, not a picture. */
const DOT_GRID = {
    backgroundImage: 'radial-gradient(circle, color-mix(in srgb, var(--line) 70%, transparent) 1px, transparent 1.5px)',
    backgroundSize: '16px 16px',
} as const;

const GRID = 'm-0 grid list-none grid-cols-2 gap-x-3 gap-y-5 p-0 md:grid-cols-3 lg:grid-cols-4';

/** The other view of the same Places, by its name. */
function Toggle({ view, onChange }: { view: MapView; onChange(view: MapView): void }) {
    const other = view === 'map' ? 'list' : 'map';
    return (
        <button type="button" className="bare-button press focus-ring min-h-11 min-w-16 flex-none cursor-pointer rounded-full border border-field-line px-4 text-sm font-semibold text-text" onClick={() => onChange(other)}>
            {other === 'map' ? 'World Map' : 'List'}
        </button>
    );
}

function Frame({
    storyId,
    chatId,
    storyName,
    strip,
    note,
    toggle,
    children,
}: {
    storyId: number | string;
    chatId: number | string | null;
    storyName?: string | null;
    strip?: string | null;
    note?: string | null;
    toggle?: ReactNode;
    children: ReactNode;
}) {
    // Back goes to where the Map was opened from: the Chat, or the Story page.
    const back = chatId === null ? storyPageHref(storyId) : `/stories/${storyId}/chats/${chatId}`;
    return (
        <main className="mx-auto w-full max-w-[45rem]">
            <header className="flex items-center gap-2 max-lg:-mx-2">
                <Link href={back} className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text lg:hidden" aria-label="Back">
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                <h1 className="m-0 min-w-0 flex-1 truncate text-xl lg:pl-2 font-semibold not-italic">World Map</h1>
                {toggle}
                <Link href={back} className="bare-button press focus-ring hidden size-11 flex-none place-items-center rounded-full text-muted lg:grid" aria-label="Close">
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
            </header>
            {(storyName || strip || note) && (
                <div className="mt-1 mb-3 flex min-w-0 flex-col text-sm text-muted max-lg:px-2 lg:px-2">
                    {storyName && (
                        <span className="truncate" title={storyName}>
                            {storyName}
                        </span>
                    )}
                    {strip && <span className="[overflow-wrap:anywhere]">{strip}</span>}
                    {note && <span className="[overflow-wrap:anywhere]" data-nothing-open="">{note}</span>}
                </div>
            )}
            {children}
        </main>
    );
}

/** A Place's name under its dot: the first 12 characters, then "…". */
const shortName = (name: string) => (name.length > 12 ? `${name.slice(0, 12).trimEnd()}…` : name);

function MapLoading() {
    return (
        // Only once it takes a while: a painted World Map has nothing of this look.
        <div role="status" aria-label="Loading the World Map…" className="animate-fade-in [animation-delay:500ms] [animation-fill-mode:backwards]">
            <ul aria-hidden="true" className={`${GRID} motion-safe:animate-pulse-soft`}>
                {Array.from({ length: 6 }, (_, cell) => (
                    <li key={cell} className="flex flex-col items-center gap-2">
                        <span className="size-14 rounded-full bg-line" />
                        <span className="h-3 w-16 rounded-sm bg-line" />
                    </li>
                ))}
            </ul>
        </div>
    );
}

function MapFailed({ onRetry }: { onRetry(): void }) {
    return (
        <div role="alert" className="notice flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="m-0 min-w-0 flex-1 basis-48 font-semibold">Could not load the World Map.</p>
            <button type="button" className="button button-quiet !ml-0" onClick={onRetry}>
                Try again
            </button>
        </div>
    );
}

/** The Map of a Story, opened from a Chat (`chatId`) or from the Story page. */
/** A thin halo in the surface colour keeps Place names readable on Grass and Road without a background box. */
const LABEL_HALO = { textShadow: '0 0 2px var(--surface), 0 0 2px var(--surface), 0 1px 3px var(--surface), 0 0 6px var(--surface)' } as const;

export function StoryMap({ storyId, chatId }: { storyId: string; chatId: string | null }) {
    const story = useApiQuery<Story>(`/stories/${storyId}`);
    // A Chat is told of its own Places only; the author's list names those hidden from it.
    const places = useApiQuery<Places>(chatId === null ? `/stories/${storyId}/places` : chatPlacesPath(storyId, chatId));
    if (story.status === 'error' || places.status === 'error') {
        const retry = () => {
            story.retry();
            places.retry();
        };
        return (
            <Frame storyId={storyId} chatId={chatId}>
                <MapFailed onRetry={retry} />
            </Frame>
        );
    }
    if (story.status === 'loading' || places.status === 'loading') {
        return (
            <Frame storyId={storyId} chatId={chatId}>
                <MapLoading />
            </Frame>
        );
    }
    return chatId === null ? (
        <NoChatMap story={story.data} places={{ ...places.data, places: openlyShown(places.data.places) }} />
    ) : (
        <WithChat story={story.data} places={places.data} chatId={chatId} />
    );
}

/**
 * The Map without a Chat (the Story's own view). GET /stories/:id carries no latestChat, so the latest
 * Chat is read from the Home list, which has one per Story: when there is one, the Map offers its rooms.
 */
function NoChatMap({ story, places }: { story: Story; places: Places }) {
    const listed = useApiQuery<{ stories: StorySummary[] }>('/stories');
    const latestChat = listed.status === 'ready' ? (listed.data.stories.find((one) => one.id === story.id)?.latestChat ?? null) : null;
    return <MapBody story={story} places={places} chat={null} rooms={null} latestChat={latestChat} />;
}

function WithChat({ story, places, chatId }: { story: Story; places: Places; chatId: string }) {
    const chat = useApiQuery<Chat>(`/stories/${story.id}/chats/${chatId}`);
    // Which Places this Chat has reached. If it cannot be read, the Map is step 1 (a sheet for every Place).
    const rooms = useApiQuery<RoomsList>(roomsPath(story.id, chatId));
    // Back on the page: the story may have moved on, its Place and its light.
    const [latest, setLatest] = useState<{ chat: Chat; rooms: RoomsList } | null>(null);
    useEffect(() => {
        const onShown = () => {
            if (document.visibilityState !== 'visible') return;
            Promise.all([apiFetch<Chat>(`/stories/${story.id}/chats/${chatId}`), apiFetch<RoomsList>(roomsPath(story.id, chatId))]).then(
                ([now, open]) => setLatest({ chat: now, rooms: open }),
                () => {},
            );
        };
        document.addEventListener('visibilitychange', onShown);
        return () => document.removeEventListener('visibilitychange', onShown);
    }, [chatId, story.id]);
    if (chat.status === 'error') {
        return (
            <Frame storyId={story.id} chatId={chatId}>
                <MapFailed onRetry={chat.retry} />
            </Frame>
        );
    }
    if (chat.status === 'loading' || rooms.status === 'loading') {
        return (
            <Frame storyId={story.id} chatId={chatId} storyName={storyTitle(story)}>
                <MapLoading />
            </Frame>
        );
    }
    return <MapBody story={story} places={places} chat={latest?.chat ?? chat.data} rooms={latest?.rooms ?? (rooms.status === 'ready' ? rooms.data : null)} />;
}

type Open =
    | { kind: 'place'; placeId: number | 'met' }
    | { kind: 'character'; id: number }
    | { kind: 'more' }
    | null;

function MapBody({ story, places, chat, rooms, latestChat = null }: { story: Story; places: Places; chat: Chat | null; rooms: RoomsList | null; latestChat?: LatestChat | null }) {
    const view = useMapView();
    const paintedView = usePaintedMapView();
    const router = useRouter();
    const [open, setOpen] = useState<Open>(null);
    // A Place is open when this Chat's story has reached it; closed ones only say so. No list: step 1, a sheet for all.
    const openById = new Map((rooms?.places ?? []).map((one) => [one.id, one.open]));
    const stateOf = (place: Place): 'open' | 'closed' | 'sheet' => {
        const flag = openById.get(place.id);
        return flag === undefined ? 'sheet' : flag ? 'open' : 'closed';
    };
    const [closedChip, setClosedChip] = useState<ClosedTap | null>(null);
    const chipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (chipTimer.current) clearTimeout(chipTimer.current); }, []);
    /** Tap on a Place: the room when open, the chip when closed, else the step 1 sheet. */
    const tapPlace = (place: Place, on: ClosedTap['on'] = 'list') => {
        const state = stateOf(place);
        if (state === 'open' && chat) {
            router.push(roomHref(story.id, chat.id, place.id));
            return;
        }
        if (state === 'closed') {
            setClosedChip({ placeId: place.id, words: `You haven't been to ${place.name} yet.`, on });
            if (chipTimer.current) clearTimeout(chipTimer.current);
            chipTimer.current = setTimeout(() => setClosedChip(null), 2000);
            return;
        }
        setOpen({ kind: 'place', placeId: place.id });
    };
    const nothingOpen = rooms !== null && rooms.places.length > 0 && !rooms.places.some((one) => one.open);
    const current = currentPlace(chat, places.places);
    // Those inside another are met by going into that one; when the story is at one, its big Place is marked here.
    const shown = bigPlaces(places.places);
    const bigger = current.kind === 'listed' ? biggerOf(places.places, current.placeId) : null;
    const markedId = current.kind === 'listed' ? (bigger?.id ?? current.placeId) : null;
    const storyWords = current.kind === 'listed' && bigger ? `The story is at ${current.name}` : 'The story is here';
    const here = chat ? shownCast(chat, story.characters).shown.filter((character) => !chat.sittingOut.includes(character.id)) : [];
    const hasCurrent = current.kind === 'listed' || current.kind === 'met';
    const hereNow = hasCurrent ? here : [];
    const strip =
        current.kind === 'no-chat'
            ? 'Start a Chat to see who is here.'
            : current.kind === 'none'
              ? 'No Place yet. The story will choose one.'
              : `The story is at ${current.name}`;
    const firstNames = (list: typeof here) => list.map((character) => character.name.trim().split(/\s+/)[0]);
    const metName = current.kind === 'met' ? current.name : null;
    const metUrl = metName ? placePictureUrl(placePicturePath(metPictures(places.met, metName)), MAP_PICTURE_WIDTH) : null;
    const empty = shown.length === 0;
    const positioned = shown.filter(isPlaced);
    const unplaced = shown.filter((place) => !isPlaced(place));
    const badgesOnCanvas = positioned.some((place) => place.id === markedId);
    // The window opens on where the story is, else on the first Place that has a spot.
    const hereSpot = positioned.find((place) => place.id === markedId);
    const win = useMapWindow(hereSpot ?? positioned[0] ?? null);

    const badges = (
        <>
            {hereNow.length === 0 ? (
                <p className="m-0 max-w-64 text-center text-sm text-muted">Nobody is in the story here. Turn someone on in Who&apos;s here.</p>
            ) : (
                <ul className="m-0 flex list-none flex-wrap justify-center gap-3 p-0" aria-label="In the story here">
                    {hereNow.slice(0, MAP_BADGES_SHOWN).map((character, order) => (
                        <CharacterBadge key={character.id} name={character.name} order={order} onOpen={() => setOpen({ kind: 'character', id: character.id })} />
                    ))}
                    {hereNow.length > MAP_BADGES_SHOWN && <MoreBadge count={hereNow.length - MAP_BADGES_SHOWN} onOpen={() => setOpen({ kind: 'more' })} />}
                </ul>
            )}
        </>
    );
    const metCell = metName && (
        <PlaceCell key="met" name={metName} url={metUrl} current={storyWords} met onOpen={() => setOpen({ kind: 'place', placeId: 'met' })}>
            {badges}
        </PlaceCell>
    );

    const sheet = (() => {
        if (!open) return null;
        const close = () => setOpen(null);
        const placeName = current.kind === 'listed' || current.kind === 'met' ? current.name : '';
        if (open.kind === 'character') {
            const character = story.characters.find((one) => one.id === open.id);
            return character ? <CharacterSheet name={character.name} place={placeName} onClose={close} /> : null;
        }
        if (open.kind === 'more') return <CharactersSheet names={here.map((character) => character.name)} place={placeName} onClose={close} />;
        if (open.placeId === 'met') {
            const pictures = metName ? metPictures(places.met, metName) : undefined;
            return <PlaceSheet name={metName ?? ''} looks="" pictureUrl={placePictureUrl(placePicturePath(pictures), 640)} current={storyWords} here={firstNames(here)} onClose={close} />;
        }
        const place = places.places.find((one) => one.id === open.placeId);
        if (!place) return null;
        const isCurrent = place.id === markedId;
        return (
            <PlaceSheet
                name={place.name}
                looks={place.looks}
                pictureUrl={placePictureUrl(placePicturePath(place.pictures), 640)}
                current={isCurrent ? storyWords : null}
                here={isCurrent ? firstNames(here) : []}
                onClose={close}
            />
        );
    })();

    // A Room opens only for a Chat (CONTEXT.md, "Room"): without one, the latest Chat's Map is the way in.
    const latestChatMap = current.kind === 'no-chat' && latestChat ? mapHref(story.id, latestChat.id) : null;

    const NOTHING_OPEN = 'No Place is open yet. Places open as the story reaches them.';
    const metRow = metName && (
        <li>
            <button
                type="button"
                className="bare-button press focus-ring flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left text-text"
                aria-label={`${metName}. Met on the way. The story is here.`}
                onClick={() => setOpen({ kind: 'place', placeId: 'met' })}
            >
                <PlaceDisc url={metUrl} size={40} met current />
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold" title={metName}>
                        {metName}
                    </span>
                    <span className="text-xs font-bold text-muted">Met on the way</span>
                    <span className="text-xs font-bold text-rewrite-text">The story is here</span>
                    {hereNow.length > 0 && <span className="truncate text-sm text-muted">{firstNames(hereNow).join(', ')}</span>}
                </span>
            </button>
        </li>
    );
    const closedNote = closedChip && (
        <p role="status" data-closed-chip="" className="pointer-events-none fixed inset-x-4 bottom-20 z-50 mx-auto w-fit max-w-full rounded-md border border-line bg-surface px-3 py-2 text-center text-sm font-semibold text-text shadow-md [overflow-wrap:anywhere]">
            {closedChip.words}
        </p>
    );

    if (places.worldMap && shown.some((place) => places.worldMap!.places.some((spot) => spot.placeId === place.id))) {
        const map = places.worldMap;
        const spotted = shown.flatMap((place): PaintedSpot[] => {
            const at = map.places.find((spot) => spot.placeId === place.id);
            const state = stateOf(place);
            return at ? [{ at, name: place.name, state, story: place.id === markedId ? storyWords : null, href: state === 'open' && chat ? roomHref(story.id, chat.id, place.id) : null }] : [];
        });
        const onPainting = spotted.some((spot) => spot.story !== null);
        const row = (place: Place, inside: boolean) => {
            const isHere = current.kind === 'listed' && current.placeId === place.id;
            return <ListRow key={place.id} place={place} current={isHere ? 'The story is here' : null} edged={isHere} inside={inside} names={firstNames(hereNow)} state={stateOf(place)} note={closedChip?.on === 'list' && closedChip.placeId === place.id ? closedChip.words : null} onOpen={() => tapPlace(place)} />;
        };
        return (
            <PaintedMap
                storyName={storyTitle(story)}
                back={chat === null ? storyPageHref(story.id) : `/stories/${story.id}/chats/${chat.id}`}
                map={map}
                spots={spotted.sort((a, b) => Number(b.story !== null) - Number(a.story !== null))}
                light={chat ? lightOf(chat.timeOfDay) : 'day'}
                view={paintedView}
                onView={setPaintedMapView}
                onTap={(placeId, at) => tapPlace(shown.find((place) => place.id === placeId)!, at)}
                closed={closedChip}
                more={shown.length - spotted.length}
                foot={
                    (!onPainting || nothingOpen || latestChatMap) && (
                        <>
                            {nothingOpen && <MapNote>{NOTHING_OPEN}</MapNote>}
                            {/* The way to a Chat says more than that one is missing, and both would lie over the names. */}
                            {!onPainting && !latestChatMap && (
                                <MapNote>
                                    {strip}
                                    {metName && <span className="block text-xs text-painted-muted">Met on the way</span>}
                                </MapNote>
                            )}
                            {latestChatMap && (
                                <Link href={latestChatMap} className="button pointer-events-auto !m-0 !px-4 text-sm">
                                    Open the World Map of your latest Chat.
                                </Link>
                            )}
                        </>
                    )
                }
                list={
                    <ul role="list" aria-label="Places" className="m-0 flex list-none flex-col gap-1 p-0">
                        {listOrder(places.places, current.kind === 'listed' ? current.placeId : null).map((place) => row(place, place.insideId !== null))}
                        {metRow}
                    </ul>
                }
            >
                {sheet}
            </PaintedMap>
        );
    }

    return (
        <Frame
            storyId={story.id}
            chatId={chat?.id ?? null}
            storyName={storyTitle(story)}
            strip={strip}
            note={nothingOpen ? NOTHING_OPEN : null}
            toggle={empty ? null : <Toggle view={view} onChange={setMapView} />}
        >
            {latestChatMap && (
                <Link href={latestChatMap} className="button button-quiet mb-3 w-full sm:w-auto sm:self-start">
                    Open the World Map of your latest Chat.
                </Link>
            )}
            {empty ? (
                <div className="grid gap-4">
                    <section className="card grid gap-2" aria-label="No Places yet">
                        <h2 className="m-0 text-lg">No Places yet</h2>
                        <p className="m-0 text-md text-muted">Add Places in the Story editor and they will show here.</p>
                        <Link href={`/stories/${story.id}`} className="button w-full sm:w-auto sm:self-start">
                            Edit Story
                        </Link>
                    </section>
                    {metCell && <ul className={GRID}>{metCell}</ul>}
                </div>
            ) : view === 'list' ? (
                <ul role="list" aria-label="Places" className="m-0 flex list-none flex-col gap-1 p-0">
                    {shown.map((place) => (
                        <ListRow
                            key={place.id}
                            place={place}
                            current={place.id === markedId ? storyWords : null}
                            names={firstNames(hereNow)}
                            state={stateOf(place)}
                            onOpen={() => tapPlace(place)}
                        />
                    ))}
                    {metRow}
                </ul>
            ) : positioned.length > 0 ? (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
                    <div className="min-w-0">
                    <PanView win={win} label="Places on the World Map" panFromDots>
                        <StoryTerrain storyId={story.id} />
                        {positioned.map((place) => {
                            const isCurrent = place.id === markedId;
                            const align = place.x <= 25 ? 'left-0 items-start text-left' : place.x >= 75 ? 'right-0 items-end text-right' : 'left-1/2 -translate-x-1/2 items-center text-center';
                            return (
                                <button
                                    key={place.id}
                                    type="button"
                                    data-place={place.id}
                                    className="bare-button press focus-ring absolute size-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full text-text"
                                    style={edgeStyle(place.x, place.y)}
                                    aria-label={dotLabel(place.name, isCurrent ? storyWords : null, stateOf(place))}
                                    aria-disabled={stateOf(place) === 'closed' ? true : undefined}
                                    onClick={() => tapPlace(place)}
                                >
                                    <PlaceDot url={placePictureUrl(placePicturePath(place.pictures), MAP_PICTURE_WIDTH)} ringed={isCurrent} closed={stateOf(place) === 'closed'} name={place.name} />
                                    <span style={LABEL_HALO} className={`pointer-events-none absolute top-full mt-0.5 flex w-max flex-col leading-tight ${align} ${isCurrent ? 'max-w-32 text-sm font-semibold' : 'max-w-24 text-xs'} ${stateOf(place) === 'closed' ? 'text-faint' : ''}`}>
                                        <span className={isCurrent ? '[overflow-wrap:anywhere]' : 'truncate'}>{isCurrent ? place.name : shortName(place.name)}</span>
                                        {isCurrent && <span className="text-xs font-bold text-rewrite-text">{storyWords}</span>}
                                    </span>
                                </button>
                            );
                        })}
                    </PanView>
                    <div className="mt-2 flex items-start gap-3">
                        <p className="m-0 min-w-0 flex-1 text-sm text-muted">{win.view.pannable ? 'Drag the World Map to look around.' : ''}</p>
                        <Link href={`/stories/${story.id}/map/terrain`} className="button button-quiet !ml-0 flex-none">
                            Edit Terrain
                        </Link>
                        <Locator win={win} marks={positioned.map((place) => ({ x: place.x, y: place.y, accent: place.id === hereSpot?.id }))} />
                    </div>
                    </div>
                    {badgesOnCanvas && <div className="flex justify-center">{badges}</div>}
                    {(unplaced.length > 0 || metCell) && (
                        <section aria-label={unplaced.length > 0 ? 'Not placed yet' : undefined}>
                            {unplaced.length > 0 && <h2 className="m-0 mb-2 text-md font-bold text-muted">Not placed yet</h2>}
                            <div className="rounded-lg px-1 py-4" style={DOT_GRID}>
                                <ul role="list" aria-label="Places not placed yet" className={`${GRID} max-sm:px-0`}>
                                    {unplaced.map((place) => {
                                        const isCurrent = place.id === markedId;
                                        return (
                                            <PlaceCell
                                                key={place.id}
                                                name={place.name}
                                                url={placePictureUrl(placePicturePath(place.pictures), MAP_PICTURE_WIDTH)}
                                                current={isCurrent ? storyWords : null}
                                                closed={stateOf(place) === 'closed'}
                                                onOpen={() => tapPlace(place)}
                                            >
                                                {isCurrent ? badges : null}
                                            </PlaceCell>
                                        );
                                    })}
                                    {metCell}
                                </ul>
                            </div>
                        </section>
                    )}
                </div>
            ) : (
                <div className="grid gap-3">
                    {/* Nothing is placed yet: say so and lead to the Arrange view instead of a bare dot grid. */}
                    <div className="grid gap-2">
                        <p className="m-0 text-md text-muted">No Place is on the World Map yet.</p>
                        <Link href={`/stories/${story.id}/map/arrange`} className="button w-full sm:w-auto sm:self-start">
                            Arrange the World Map
                        </Link>
                    </div>
                    <div className="rounded-lg px-1 py-4" style={DOT_GRID}>
                        <ul role="list" aria-label="Places" className={`${GRID} max-sm:px-0`}>
                            {shown.map((place) => {
                                const isCurrent = place.id === markedId;
                                return (
                                    <PlaceCell
                                        key={place.id}
                                        name={place.name}
                                        url={placePictureUrl(placePicturePath(place.pictures), MAP_PICTURE_WIDTH)}
                                        current={isCurrent ? storyWords : null}
                                        closed={stateOf(place) === 'closed'}
                                        onOpen={() => tapPlace(place)}
                                    >
                                        {isCurrent ? badges : null}
                                    </PlaceCell>
                                );
                            })}
                            {metCell}
                        </ul>
                    </div>
                </div>
            )}
            {sheet}
            {closedNote}
        </Frame>
    );
}

/** `current` is what is said of the Place where the story is; null for the others. */
const dotLabel = (name: string, current: string | null, state: 'open' | 'closed' | 'sheet') =>
    state === 'closed' ? `${name}. Not visited yet.` : [name, current, state === 'open' ? 'Go in' : null].filter((one) => one !== null).join('. ') + (state === 'open' || current ? '.' : '');

/** `edged` marks the row of the story's own Place, `inside` sets one in under its big Place, and `note` is said of it for a moment: all in the List beside a painted World Map. */
function ListRow({ place, current, edged, inside, note, names, state, onOpen }: { place: Place; current: string | null; edged?: boolean; inside?: boolean; note?: string | null; names: string[]; state: 'open' | 'closed' | 'sheet'; onOpen(): void }) {
    const closed = state === 'closed';
    return (
        <li className={inside ? 'pl-6' : undefined}>
            <button
                type="button"
                className={`bare-button press focus-ring flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left text-text ${edged ? '!border-2 !border-accent' : ''}`}
                aria-label={dotLabel(place.name, current, state)}
                aria-disabled={closed ? true : undefined}
                onClick={onOpen}
            >
                {closed ? <ClosedDot name={place.name} size={40} /> : <PlaceDisc url={placePictureUrl(placePicturePath(place.pictures), MAP_PICTURE_WIDTH)} current={current !== null} size={40} />}
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold" title={place.name}>
                        {place.name}
                    </span>
                    {closed && <span className="text-xs font-bold text-faint">Not visited yet</span>}
                    {current && <span className="text-xs font-bold text-rewrite-text">{current}</span>}
                    {current && names.length > 0 && <span className="truncate text-sm text-muted">{names.join(', ')}</span>}
                </span>
                {closed && <LockIcon size={16} className="flex-none text-faint" />}
                {state === 'open' && <ChevronRight />}
            </button>
            {note && (
                <p role="status" data-closed-chip="" className="m-0 pr-2 pb-2 pl-15 text-sm font-semibold text-text [overflow-wrap:anywhere]">
                    {note}
                </p>
            )}
        </li>
    );
}

/** A quiet arrow at the end of an open row: it goes into the Place. */
function ChevronRight() {
    return (
        <span aria-hidden="true" className="flex-none text-muted">
            <ChevronLeftIcon size={18} strokeWidth={2} className="rotate-180" />
        </span>
    );
}

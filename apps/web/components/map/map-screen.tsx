'use client';

import Link from 'next/link';
import { ReactNode, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ChevronLeftIcon, CloseIcon } from '@/components/icons';
import { CharacterBadge, MoreBadge } from '@/components/map/character-badge';
import { Locator, MapView as PanView, useMapWindow } from '@/components/map/map-window';
import { PlaceCell, PlaceDisc } from '@/components/map/place-cell';
import { PlaceDot } from '@/components/map/place-dot';
import { CharacterSheet, CharactersSheet, PlaceSheet } from '@/components/map/place-sheet';
import { edgeStyle, isPlaced } from '@/lib/arrange';
import { Chat, shownCast } from '@/lib/chat';
import { currentPlace, MAP_BADGES_SHOWN, MapView, metPictures, placePicturePath, placePictureUrl, setMapView, useMapView } from '@/lib/map';
import { Place, Places } from '@/lib/places';
import { Story, storyTitle } from '@/lib/story';

// The Map (CONTEXT.md, "Map"; brief 2026-12-10-story-map-step-1): every Place of a Story on one page,
// the Chat's current Place marked, the Characters in the story shown there. Look only.

/** A quiet dot grid behind the Map: a background, not a picture. */
const DOT_GRID = {
    backgroundImage: 'radial-gradient(circle, color-mix(in srgb, var(--line) 70%, transparent) 1px, transparent 1.5px)',
    backgroundSize: '16px 16px',
} as const;

const GRID = 'm-0 grid list-none grid-cols-2 gap-x-3 gap-y-5 p-0 md:grid-cols-3 lg:grid-cols-4';

/** Map | List: two segments, 44px tall, at least 64px wide. */
function Toggle({ view, onChange }: { view: MapView; onChange(view: MapView): void }) {
    return (
        <div role="group" aria-label="View" className="flex flex-none rounded-full border border-field-line p-0.5">
            {(['map', 'list'] as const).map((one) => (
                <button
                    key={one}
                    type="button"
                    aria-pressed={view === one}
                    className="bare-button press focus-ring min-h-11 min-w-16 cursor-pointer rounded-full px-3 text-sm font-semibold text-text aria-pressed:bg-accent-fill aria-pressed:text-accent-text"
                    onClick={() => onChange(one)}
                >
                    {one === 'map' ? 'Map' : 'List'}
                </button>
            ))}
        </div>
    );
}

function Frame({
    storyId,
    chatId,
    storyName,
    strip,
    toggle,
    children,
}: {
    storyId: number | string;
    chatId: number | string | null;
    storyName?: string | null;
    strip?: string | null;
    toggle?: ReactNode;
    children: ReactNode;
}) {
    // Back goes to where the Map was opened from: the Chat, or the Stories.
    const back = chatId === null ? '/' : `/stories/${storyId}/chats/${chatId}`;
    return (
        <main className="mx-auto w-full max-w-[45rem]">
            <header className="flex items-center gap-2 max-lg:-mx-2">
                <Link href={back} className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text lg:hidden" aria-label="Back">
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                <h1 className="m-0 min-w-0 flex-1 truncate text-xl lg:pl-2">Map</h1>
                {toggle}
                <Link href={back} className="bare-button press focus-ring hidden size-11 flex-none place-items-center rounded-full text-muted lg:grid" aria-label="Close">
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
            </header>
            {(storyName || strip) && (
                <div className="mt-1 mb-3 flex min-w-0 flex-col text-sm text-muted max-lg:px-2 lg:px-2">
                    {storyName && (
                        <span className="truncate" title={storyName}>
                            {storyName}
                        </span>
                    )}
                    {strip && <span className="[overflow-wrap:anywhere]">{strip}</span>}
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
        <div role="status" aria-label="Loading the Map…">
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
            <p className="m-0 min-w-0 flex-1 basis-48 font-semibold">Could not load the Map.</p>
            <button type="button" className="button button-quiet !ml-0" onClick={onRetry}>
                Try again
            </button>
        </div>
    );
}

/** The Map of a Story, opened from a Chat (`chatId`) or from the Story's sheet. */
export function StoryMap({ storyId, chatId }: { storyId: string; chatId: string | null }) {
    const story = useApiQuery<Story>(`/stories/${storyId}`);
    const places = useApiQuery<Places>(`/stories/${storyId}/places`);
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
        <MapBody story={story.data} places={places.data} chat={null} />
    ) : (
        <WithChat story={story.data} places={places.data} chatId={chatId} />
    );
}

function WithChat({ story, places, chatId }: { story: Story; places: Places; chatId: string }) {
    const chat = useApiQuery<Chat>(`/stories/${story.id}/chats/${chatId}`);
    if (chat.status === 'error') {
        return (
            <Frame storyId={story.id} chatId={chatId}>
                <MapFailed onRetry={chat.retry} />
            </Frame>
        );
    }
    if (chat.status === 'loading') {
        return (
            <Frame storyId={story.id} chatId={chatId} storyName={storyTitle(story)}>
                <MapLoading />
            </Frame>
        );
    }
    return <MapBody story={story} places={places} chat={chat.data} />;
}

type Open =
    | { kind: 'place'; placeId: number | 'met' }
    | { kind: 'character'; id: number }
    | { kind: 'more' }
    | null;

function MapBody({ story, places, chat }: { story: Story; places: Places; chat: Chat | null }) {
    const view = useMapView();
    const [open, setOpen] = useState<Open>(null);
    const current = currentPlace(chat, places.places);
    const here = chat ? shownCast(chat, story.characters).shown.filter((character) => !chat.sittingOut.includes(character.id)) : [];
    const hasCurrent = current.kind === 'listed' || current.kind === 'met';
    const hereNow = hasCurrent ? here : [];
    const strip =
        current.kind === 'no-chat'
            ? 'Start a Chat to see who is here.'
            : current.kind === 'none'
              ? 'No Place yet. The story will choose one.'
              : `Now at: ${current.name}`;
    const firstNames = (list: typeof here) => list.map((character) => character.name.trim().split(/\s+/)[0]);
    const metName = current.kind === 'met' ? current.name : null;
    const metUrl = metName ? placePictureUrl(placePicturePath(metPictures(places.met, metName)), 160) : null;
    const empty = places.places.length === 0;
    const positioned = places.places.filter(isPlaced);
    const unplaced = places.places.filter((place) => !isPlaced(place));
    const badgesOnCanvas = current.kind === 'listed' && positioned.some((place) => place.id === current.placeId);
    // The window opens on "You are here", else on the first Place that has a spot.
    const hereSpot = current.kind === 'listed' ? positioned.find((place) => place.id === current.placeId) : undefined;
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
        <PlaceCell key="met" name={metName} url={metUrl} current met onOpen={() => setOpen({ kind: 'place', placeId: 'met' })}>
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
            return <PlaceSheet name={metName ?? ''} looks="" pictureUrl={placePictureUrl(placePicturePath(pictures), 640)} current here={firstNames(here)} onClose={close} />;
        }
        const place = places.places.find((one) => one.id === open.placeId);
        if (!place) return null;
        const isCurrent = current.kind === 'listed' && current.placeId === place.id;
        return (
            <PlaceSheet
                name={place.name}
                looks={place.looks}
                pictureUrl={placePictureUrl(placePicturePath(place.pictures), 640)}
                current={isCurrent}
                here={isCurrent ? firstNames(here) : []}
                onClose={close}
            />
        );
    })();

    return (
        <Frame
            storyId={story.id}
            chatId={chat?.id ?? null}
            storyName={storyTitle(story)}
            strip={strip}
            toggle={empty ? null : <Toggle view={view} onChange={setMapView} />}
        >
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
                    {places.places.map((place) => (
                        <ListRow
                            key={place.id}
                            place={place}
                            current={current.kind === 'listed' && current.placeId === place.id}
                            names={firstNames(hereNow)}
                            onOpen={() => setOpen({ kind: 'place', placeId: place.id })}
                        />
                    ))}
                    {metName && (
                        <li>
                            <button
                                type="button"
                                className="bare-button press focus-ring flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left text-text"
                                aria-label={`${metName}, met on the way, you are here`}
                                onClick={() => setOpen({ kind: 'place', placeId: 'met' })}
                            >
                                <PlaceDisc url={metUrl} size={40} met current />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate font-semibold" title={metName}>
                                        {metName}
                                    </span>
                                    <span className="text-xs font-bold text-muted">Met on the way</span>
                                    <span className="text-xs font-bold text-rewrite-text">You are here</span>
                                    {hereNow.length > 0 && <span className="truncate text-sm text-muted">{firstNames(hereNow).join(', ')}</span>}
                                </span>
                            </button>
                        </li>
                    )}
                </ul>
            ) : positioned.length > 0 ? (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
                    <div className="min-w-0">
                    <PanView win={win} label="Places on the Map" panFromDots>
                        {positioned.map((place) => {
                            const isCurrent = current.kind === 'listed' && current.placeId === place.id;
                            const align = place.x <= 25 ? 'left-0 items-start text-left' : place.x >= 75 ? 'right-0 items-end text-right' : 'left-1/2 -translate-x-1/2 items-center text-center';
                            return (
                                <button
                                    key={place.id}
                                    type="button"
                                    data-place={place.id}
                                    className="bare-button press focus-ring absolute size-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full text-text"
                                    style={edgeStyle(place.x, place.y)}
                                    aria-label={isCurrent ? `${place.name}, you are here` : place.name}
                                    onClick={() => setOpen({ kind: 'place', placeId: place.id })}
                                >
                                    <PlaceDot url={placePictureUrl(placePicturePath(place.pictures), 160)} ringed={isCurrent} />
                                    <span className={`pointer-events-none absolute top-full mt-0.5 flex w-max flex-col leading-tight ${align} ${isCurrent ? 'max-w-32 text-sm font-semibold' : 'max-w-24 text-xs'}`}>
                                        <span className={isCurrent ? '[overflow-wrap:anywhere]' : 'truncate'}>{isCurrent ? place.name : shortName(place.name)}</span>
                                        {isCurrent && <span className="text-xs font-bold text-rewrite-text">You are here</span>}
                                    </span>
                                </button>
                            );
                        })}
                    </PanView>
                    <div className="mt-2 flex items-start gap-3">
                        <p className="m-0 min-w-0 flex-1 text-sm text-muted">{win.view.pannable ? 'Drag the Map to look around.' : ''}</p>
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
                                        const isCurrent = current.kind === 'listed' && current.placeId === place.id;
                                        return (
                                            <PlaceCell
                                                key={place.id}
                                                name={place.name}
                                                url={placePictureUrl(placePicturePath(place.pictures), 160)}
                                                current={isCurrent}
                                                onOpen={() => setOpen({ kind: 'place', placeId: place.id })}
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
                <div className="rounded-lg px-1 py-4" style={DOT_GRID}>
                    <ul role="list" aria-label="Places" className={`${GRID} max-sm:px-0`}>
                        {places.places.map((place) => {
                            const isCurrent = current.kind === 'listed' && current.placeId === place.id;
                            return (
                                <PlaceCell
                                    key={place.id}
                                    name={place.name}
                                    url={placePictureUrl(placePicturePath(place.pictures), 160)}
                                    current={isCurrent}
                                    onOpen={() => setOpen({ kind: 'place', placeId: place.id })}
                                >
                                    {isCurrent ? badges : null}
                                </PlaceCell>
                            );
                        })}
                        {metCell}
                    </ul>
                </div>
            )}
            {sheet}
        </Frame>
    );
}

function ListRow({ place, current, names, onOpen }: { place: Place; current: boolean; names: string[]; onOpen(): void }) {
    return (
        <li>
            <button
                type="button"
                className="bare-button press focus-ring flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left text-text"
                aria-label={current ? `${place.name}, you are here` : place.name}
                onClick={onOpen}
            >
                <PlaceDisc url={placePictureUrl(placePicturePath(place.pictures), 160)} current={current} size={40} />
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold" title={place.name}>
                        {place.name}
                    </span>
                    {current && <span className="text-xs font-bold text-rewrite-text">You are here</span>}
                    {current && names.length > 0 && <span className="truncate text-sm text-muted">{names.join(', ')}</span>}
                </span>
            </button>
        </li>
    );
}

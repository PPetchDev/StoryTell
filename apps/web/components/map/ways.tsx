import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { ChevronLeftIcon, LockIcon } from '@/components/icons';
import { CharacterLetter } from '@/components/map/room-parts';
import { Places } from '@/lib/places';
import { mapHref, roomHref } from '@/lib/room';
import { biggerOf, WayRow } from '@/lib/world-map';

/** The way back from a Place: into the big one it lies inside, at its door there, or to the World Map. */
export function wayBack(storyId: string, chatId: string, placeId: number | null, places: Places | null): { href: string; words: string; bigger: { id: number; name: string } | null } {
    const bigger = placeId === null ? null : biggerOf(places?.places ?? [], placeId);
    return bigger ? { href: roomHref(storyId, chatId, bigger.id, placeId), words: `Back to ${bigger.name}`, bigger } : { href: mapHref(storyId, chatId), words: 'Back to the World Map', bigger: null };
}

const CLOSED_MS = 2000;
const NOT_THERE = (name: string) => `You haven't been to ${name} yet.`;

/**
 * "Inside Brambleford" and "Ways out": every Place one can go to from here, by a door or without one. A tap on an open one
 * goes there. One the Chat has not been at says so, or, with `onClosed`, whoever has a door to it walks up to that.
 */
export function Ways<D>({ name, ways: { inside, out }, heading: Heading, onGo, onClosed, say }: { name: string; ways: { inside: WayRow<D>[]; out: WayRow<D>[] }; heading: 'h2' | 'h3'; onGo(row: WayRow<D>): void; onClosed?(row: WayRow<D> & { door: D }): void; say(words: string): void }) {
    const [closed, setClosed] = useState<number | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
    const tapClosed = (row: WayRow<D>) => {
        if (onClosed && row.door !== null) return onClosed({ ...row, door: row.door });
        setClosed(row.placeId);
        say(NOT_THERE(row.name));
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setClosed(null), CLOSED_MS);
    };
    return (
        <>
            {[{ title: `Inside ${name}`, rows: inside }, { title: 'Ways out', rows: out }].map(({ title, rows }) =>
                rows.length === 0 ? null : (
                    <section key={title} aria-label={title}>
                        <Heading className="m-0 mt-4 mb-1.5 text-md font-bold text-muted [overflow-wrap:anywhere]">
                            {title} ({rows.length})
                        </Heading>
                        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                            {rows.map((row) => (
                                <li key={row.placeId}>
                                    {row.open ? (
                                        <button type="button" aria-label={row.storyHere ? `${row.name}. The story is here.` : undefined} className={`button button-quiet button-small !m-0 min-h-11 w-full !justify-between gap-2 text-left ${row.storyHere ? '!border-2 !border-accent' : ''}`} onClick={() => onGo(row)}>
                                            <span className="flex min-w-0 flex-col">
                                                <span className="[overflow-wrap:anywhere]">{row.name}</span>
                                                {row.storyHere && <span className="text-sm font-semibold">The story is here</span>}
                                            </span>
                                            <ChevronLeftIcon size={18} strokeWidth={2} className="flex-none rotate-180" />
                                        </button>
                                    ) : (
                                        <button type="button" aria-disabled={onClosed && row.door !== null ? undefined : true} className="press focus-ring flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-line bg-quiet-fill px-3 py-1 text-left" onClick={() => tapClosed(row)}>
                                            <span className="flex min-w-0 flex-1 flex-col">
                                                <span className="text-muted [overflow-wrap:anywhere]">{row.name}</span>
                                                <span className="text-sm text-faint">Not visited yet</span>
                                                {closed === row.placeId && <span className="text-sm text-text">{NOT_THERE(row.name)}</span>}
                                            </span>
                                            <LockIcon size={16} className="flex-none text-faint" />
                                        </button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </section>
                ),
            )}
        </>
    );
}

/** The Characters at a Place, first in "In this Place". */
export function WhoIsHere({ characters }: { characters: ReadonlyArray<{ characterId: number; name: string }> }) {
    if (characters.length === 0) return <p className="m-0 text-sm text-muted">Nobody is here right now.</p>;
    return (
        <ul aria-label="Characters here" className="m-0 flex list-none flex-col gap-1 p-0">
            {characters.map((one) => (
                <li key={one.characterId} className="flex min-h-9 items-center gap-2">
                    <CharacterLetter name={one.name} />
                    <span className="min-w-0 truncate" title={one.name}>
                        {one.name}
                    </span>
                </li>
            ))}
        </ul>
    );
}

export function NoWays({ href, words }: { href: string; words: string }) {
    return (
        <div className="mt-4 flex flex-col items-start gap-2">
            <p className="m-0 text-sm text-muted">There are no doors here yet.</p>
            <Link href={href} className="button button-quiet button-small !m-0">
                {words}
            </Link>
        </div>
    );
}

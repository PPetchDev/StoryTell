import { useState } from 'react';

import { PinIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet/sheet';
import { hereNames, showsPicture } from '@/lib/map';

/**
 * The Place sheet's picture: a quiet pin card stands in when it fails to load (the Map's dots do
 * the same). The one error ends it, with no retry; a new URL starts fresh. Owner order 2026-12-20.
 */
function SheetPicture({ url }: { url: string }) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    if (!showsPicture(url, failedUrl)) return <div data-picture-failed className="grid h-24 place-items-center rounded-lg bg-quiet-fill text-muted" aria-hidden="true"><PinIcon size={32} /></div>;
    return <img src={url} alt="" className="max-h-[200px] w-full rounded-lg object-cover" onError={() => setFailedUrl(url)} />;
}

/** What a tapped Place shows: its picture, its looks, and who is here. View only: nothing here changes the Chat. */
export function PlaceSheet({
    name,
    looks,
    pictureUrl,
    current,
    here,
    onClose,
}: {
    name: string;
    looks: string;
    pictureUrl: string | null;
    /** What is said of the Place where the story is; null for the others. */
    current: string | null;
    /** First names of the Characters in the story here, in cast order. */
    here: string[];
    onClose(): void;
}) {
    return (
        <Sheet label={name} title={name} onClose={onClose}>
            <div className="flex flex-col gap-2 pb-1">
                {pictureUrl && <SheetPicture url={pictureUrl} />}
                {looks.trim() !== '' && <p className="m-0 text-md [overflow-wrap:anywhere] whitespace-pre-line">{looks}</p>}
                {current && (
                    <p className="m-0 text-md font-semibold">
                        {current}.
                        {here.length > 0 && <span className="block font-normal text-muted">Here: {hereNames(here)}</span>}
                    </p>
                )}
            </div>
        </Sheet>
    );
}

/** A Character tapped on the Map: where they are in the story. */
export function CharacterSheet({ name, place, onClose }: { name: string; place: string; onClose(): void }) {
    return (
        <Sheet label={name} title={name} onClose={onClose}>
            <p className="m-0 pb-1 text-md [overflow-wrap:anywhere]">In the story at {place}</p>
        </Sheet>
    );
}

/** The "+N" chip: everyone in the story at the current Place. */
export function CharactersSheet({ names, place, onClose }: { names: string[]; place: string; onClose(): void }) {
    return (
        <Sheet label="In the story here" title="In the story here" onClose={onClose}>
            <p className="mt-0 mb-2 text-md text-muted [overflow-wrap:anywhere]">In the story at {place}</p>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 pb-1">
                {names.map((name) => (
                    <li key={name} className="min-h-11 py-2.5 text-md [overflow-wrap:anywhere]">
                        {name}
                    </li>
                ))}
            </ul>
        </Sheet>
    );
}

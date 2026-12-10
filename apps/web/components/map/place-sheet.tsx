import { Sheet } from '@/components/sheet/sheet';
import { hereNames } from '@/lib/map';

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
    current: boolean;
    /** First names of the Characters in the story here, in cast order. */
    here: string[];
    onClose(): void;
}) {
    return (
        <Sheet label={name} title={name} onClose={onClose}>
            <div className="flex flex-col gap-2 pb-1">
                {pictureUrl && <img src={pictureUrl} alt="" className="max-h-[200px] w-full rounded-lg object-cover" />}
                {looks.trim() !== '' && <p className="m-0 text-md [overflow-wrap:anywhere] whitespace-pre-line">{looks}</p>}
                {current && (
                    <p className="m-0 text-md font-semibold">
                        Chat is here now.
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

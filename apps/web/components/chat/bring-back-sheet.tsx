'use client';

import { Sheet } from '@/components/sheet/sheet';
import { BroughtLine } from '@/lib/bring-back';

/**
 * Bring back's line chooser (.scratch/bring-a-line-back/spec.md): each line of the Message as a
 * button reading its line. A tap goes on to the Cue sheet; Close or Escape backs out, changing nothing.
 */
export function BringBackSheet({ lines, onPick, onClose }: { lines: BroughtLine[]; onPick(line: BroughtLine): void; onClose(): void }) {
    return (
        <Sheet label="Bring back a line" onClose={onClose}>
            <div className="grid gap-3 px-1 pb-1">
                <h2 className="m-0 text-lg">Bring back a line</h2>
                <p className="-mt-1 mb-0 text-md text-muted">Pick the line you mean. It goes into the Cue for the next reply.</p>
                <ul className="m-0 grid list-none gap-2 p-0">
                    {lines.map((line, index) => (
                        <li key={index}>
                            <button
                                type="button"
                                className="button button-quiet h-auto min-h-11 w-full justify-start py-2 text-left font-normal whitespace-normal [overflow-wrap:anywhere]"
                                onClick={() => onPick(line)}
                            >
                                {line.speaker && <strong className="font-semibold">{line.speaker}: </strong>}
                                {line.text}
                            </button>
                        </li>
                    ))}
                </ul>
                <button type="button" className="button button-quiet w-full" onClick={onClose}>
                    Cancel
                </button>
            </div>
        </Sheet>
    );
}

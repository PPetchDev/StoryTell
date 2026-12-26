'use client';

interface ArchivedBandProps {
    /** A turn or a write is in flight: Unarchive waits. */
    busy: boolean;
    onUnarchive(): void;
}

/**
 * Says an open Chat is archived (.scratch/archive-a-chat/spec.md), as one row above the composer's
 * box, with Unarchive. The composer stays usable: sending in the Chat unarchives it too.
 */
export function ArchivedBand({ busy, onUnarchive }: ArchivedBandProps) {
    return (
        <div className="flex min-w-0 items-center gap-2 rounded-[10px] bg-surface-raised pl-3 text-md" role="group" aria-label="Archived Chat" data-band="archived">
            <p className="m-0 min-w-0 flex-1 py-1.5 text-muted">
                Archived<span className="sr-only">: this Chat is out of the Chat list. Sending a message brings it back.</span>
            </p>
            {/* 44px tall, so the small button's touch area fills it. */}
            <div className="flex h-11 shrink-0 items-center pr-1">
                <button type="button" className="button button-quiet button-small" disabled={busy} onClick={onUnarchive}>
                    Unarchive
                </button>
            </div>
        </div>
    );
}

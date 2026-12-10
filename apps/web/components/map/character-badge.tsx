import { BADGE_FILLS } from '@/lib/map';

/**
 * A Character on the Map, for now a placeholder: a 64px sprite slot (32px art drawn at 2x) with their
 * first letter in a stepped, pixel-looking frame. A pixel picture later fills the same slot, so the
 * slot already draws pixelated and nothing around it moves (brief 2026-12-10-story-map-step-1, section 5).
 */
export function CharacterBadge({ name, order, onOpen }: { name: string; order: number; onOpen(): void }) {
    const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
    return (
        <li className="flex w-16 flex-none flex-col items-center gap-1">
            <button
                type="button"
                className={`bare-button press focus-ring grid size-16 cursor-pointer place-items-center rounded-[2px] border-2 border-line shadow-[2px_2px_0_var(--line)] [image-rendering:pixelated] ${BADGE_FILLS[order % BADGE_FILLS.length]}`}
                aria-label={name}
                onClick={onOpen}
            >
                <span className="text-[28px] leading-none font-bold" aria-hidden="true">
                    {initial}
                </span>
            </button>
            <span className="w-full truncate text-center text-xs text-muted" title={name}>
                {name.trim().split(/\s+/)[0]}
            </span>
        </li>
    );
}

/** The "+N" chip for the Characters past the first three. */
export function MoreBadge({ count, onOpen }: { count: number; onOpen(): void }) {
    return (
        <li className="flex w-16 flex-none flex-col items-center gap-1">
            <button
                type="button"
                className="bare-button press focus-ring grid size-11 cursor-pointer place-items-center rounded-[2px] border-2 border-line bg-quiet-fill text-base font-bold text-text shadow-[2px_2px_0_var(--line)]"
                aria-label={`${count} more in the story`}
                onClick={onOpen}
            >
                +{count}
            </button>
        </li>
    );
}

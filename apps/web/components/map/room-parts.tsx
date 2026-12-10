'use client';

import { CSSProperties, ReactNode, useEffect, useRef } from 'react';

import { LockIcon } from '@/components/icons';
import { PlaceFloor } from '@/lib/places';
import { DIR_LABEL } from '@/lib/room';
import { COLS, Dir, doorSide, isWalkable, pieceLabel, ROOM_H, ROOM_W, RoomDoor, RoomPiece, STEP_MS, TILE } from '@/lib/room-walk';

// The pieces the Room is drawn from (brief 2026-12-11-story-map-step-2b, section 3): floor, boxes, doors, walkers, chips, D-pad.

const LINE = 'color-mix(in srgb, var(--line) 80%, transparent)';

/** The floor's marks, tokens only: Wood = vertical lines, Stone = grid, Grass = dots; a Rug is drawn per tile (see `RugTiles`). Null is Stone. */
export function floorStyle(floor: PlaceFloor | null): CSSProperties {
    switch (floor) {
        case 'wood':
            return { backgroundImage: `linear-gradient(90deg, ${LINE} 1px, transparent 1px)`, backgroundSize: `${TILE / 2}px ${TILE}px` };
        case 'grass':
            return { backgroundImage: `radial-gradient(circle, ${LINE} 1.5px, transparent 2px)`, backgroundSize: `${TILE / 2}px ${TILE / 2}px` };
        case 'rug':
            return {};
        default:
            return {
                backgroundImage: `linear-gradient(90deg, ${LINE} 1px, transparent 1px), linear-gradient(0deg, ${LINE} 1px, transparent 1px)`,
                backgroundSize: `${TILE}px ${TILE}px`,
            };
    }
}

/** A Rug: an inset square on every tile. */
export function RugTiles() {
    return (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${COLS}, ${TILE}px)`, gridAutoRows: `${TILE}px` }}>
            {Array.from({ length: (ROOM_W / TILE) * (ROOM_H / TILE) }, (_, tile) => (
                <span key={tile} className="m-1 rounded-sm border border-line/70" />
            ))}
        </div>
    );
}

/** A piece of the central set: a named box until the pictures exist. */
export function PieceBox({ piece }: { piece: RoomPiece }) {
    const walk = isWalkable(piece.piece);
    return (
        <div
            data-piece={piece.piece}
            title={pieceLabel(piece.piece)}
            aria-hidden="true"
            className={`absolute grid place-items-center overflow-hidden rounded-sm border px-0.5 text-center text-xs leading-tight text-muted ${walk ? 'border-dashed border-line' : 'border-line bg-quiet-fill'}`}
            style={{ left: piece.col * TILE, top: piece.row * TILE, width: piece.w * TILE, height: piece.h * TILE, zIndex: walk ? 0 : (piece.row + piece.h) * 2 }}
        >
            <span className="block max-w-full truncate whitespace-nowrap">{pieceLabel(piece.piece)}</span>
        </div>
    );
}

const ARROW: Record<'top' | 'bottom' | 'left' | 'right', string> = { top: '↑', bottom: '↓', left: '←', right: '→' };

/** A door on the room's edge: accent border and an arrow outward; a closed one is dashed with a padlock and no arrow. */
export function DoorBox({ door }: { door: RoomDoor }) {
    const side = doorSide(door);
    return (
        <div
            data-door={door.toPlaceId}
            data-open={door.open ? 'true' : 'false'}
            aria-hidden="true"
            className={`absolute z-[1] grid place-items-center rounded-sm border-2 ${door.open ? 'border-accent bg-accent-soft text-accent' : 'border-dashed border-line bg-quiet-fill text-faint'}`}
            style={{ left: door.col * TILE, top: door.row * TILE, width: door.w * TILE, height: door.h * TILE }}
        >
            {door.open ? <span className="text-lg leading-none font-bold">{ARROW[side]}</span> : <LockIcon size={16} />}
        </div>
    );
}

const WALKER_MOVE = `left ${STEP_MS}ms linear, top ${STEP_MS}ms linear`;

/**
 * One walker: a box one tile big whose bottom centre is the feet. The letter badge is a 28px circle in it;
 * a sprite later takes the same box (brief section 3). `facing` is kept for that.
 */
export function Walker({ col, row, facing, owner, name, children }: { col: number; row: number; facing: Dir; owner?: boolean; name?: string; children: ReactNode }) {
    return (
        <div
            data-walker={owner ? 'owner' : name}
            data-tile={`${col},${row}`}
            data-facing={facing}
            aria-hidden="true"
            className="absolute grid place-items-center motion-reduce:!transition-none"
            style={{ left: col * TILE, top: row * TILE, width: TILE, height: TILE, zIndex: row * 2 + 3, transition: WALKER_MOVE }}
        >
            {children}
        </div>
    );
}

export function CharacterLetter({ name }: { name: string }) {
    const letter = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
    return (
        <span className="grid size-7 place-items-center rounded-full border-2 border-line bg-surface-raised text-sm leading-none font-bold text-text [image-rendering:pixelated]">{letter}</span>
    );
}

/** The owner: a plain traveller on an accent ring, never mistaken for a Character. */
export function OwnerBadge() {
    return (
        <span className="grid size-7 place-items-center rounded-full border-2 border-accent bg-accent-fill text-accent-text">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
                <circle cx="8" cy="5" r="2.6" />
                <path d="M2.8 14c0-3 2.3-4.8 5.2-4.8s5.2 1.8 5.2 4.8z" />
            </svg>
        </span>
    );
}

/** A chip above a tile (or under it near the top edge): the same words as the live region. */
export function TileChip({ tile, text, more, below, rows = 1 }: { tile: { col: number; row: number }; text: string; more?: string; below?: boolean; rows?: number }) {
    const x = Math.min(Math.max(tile.col * TILE + TILE / 2, 90), ROOM_W - 90);
    return (
        <div
            data-chip=""
            aria-hidden="true"
            className="pointer-events-none absolute z-[60] flex w-max max-w-44 flex-col rounded-md border border-line bg-surface px-2 py-1 text-center text-xs leading-snug font-semibold text-text shadow-md"
            style={{ left: x, top: below ? (tile.row + rows + 1) * TILE + 4 : tile.row * TILE - 4, transform: below ? 'translateX(-50%)' : 'translate(-50%, -100%)' }}
        >
            <span>{text}</span>
            {more && <span className="text-sm font-normal text-muted">{more}</span>}
        </div>
    );
}

/** The tap ring: 120ms on the tapped tile. */
export function TapRing({ tile }: { tile: { col: number; row: number } }) {
    return <span data-tap-ring="" aria-hidden="true" className="pointer-events-none absolute z-[50] rounded-sm border-2 border-accent" style={{ left: tile.col * TILE, top: tile.row * TILE, width: TILE, height: TILE }} />;
}

const KEYS: Array<{ dir: Dir; place: string; glyph: string }> = [
    { dir: 'up', place: 'col-start-2 row-start-1', glyph: '▲' },
    { dir: 'left', place: 'col-start-1 row-start-2', glyph: '◀' },
    { dir: 'right', place: 'col-start-3 row-start-2', glyph: '▶' },
    { dir: 'down', place: 'col-start-2 row-start-3', glyph: '▼' },
];

/** The D-pad: four 44px buttons in a cross, 132 x 132. A press steps once; holding steps every 160ms. */
export function DPad({ onStep, disabled }: { onStep(dir: Dir): void; disabled?: boolean }) {
    const timer = useRef<ReturnType<typeof setInterval> | null>(null);
    const stop = () => {
        if (timer.current) clearInterval(timer.current);
        timer.current = null;
    };
    useEffect(() => stop, []);
    return (
        <div role="group" aria-label="Walk" data-dpad="" className="grid flex-none grid-cols-[repeat(3,44px)] grid-rows-[repeat(3,44px)]">
            {KEYS.map(({ dir, place, glyph }) => (
                <button
                    key={dir}
                    type="button"
                    disabled={disabled}
                    aria-label={DIR_LABEL[dir]}
                    className={`button button-quiet press focus-ring !m-0 grid size-11 !min-h-11 !min-w-11 touch-none place-items-center !p-0 ${place}`}
                    onPointerDown={(event) => {
                        if (event.pointerType === 'mouse' && event.button !== 0) return;
                        stop();
                        onStep(dir);
                        timer.current = setInterval(() => onStep(dir), STEP_MS);
                    }}
                    onPointerUp={stop}
                    onPointerLeave={stop}
                    onPointerCancel={stop}
                    // A key press on the button (Enter, Space) is a click with no pointer: one step.
                    onClick={(event) => {
                        if (event.detail === 0) onStep(dir);
                    }}
                >
                    <span aria-hidden="true" className="text-sm leading-none">
                        {glyph}
                    </span>
                </button>
            ))}
        </div>
    );
}

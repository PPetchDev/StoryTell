'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';

import { LockIcon } from '@/components/icons';
import { CHARACTER_WALK_FRAMES, characterSprite, characterSpriteFile, characterSpriteFiles, ISO_H, ISO_LOW, ISO_ORIGIN_X, ISO_ORIGIN_Y, ISO_SPRITE, ISO_TALL, ISO_WALL_H, ISO_WORLD_H, ISO_WORLD_W, ISO_W, isoBox, isoCentre, isoTop, mirroredInstance, mirroredWalkDir, OWNER_FEET_Y, ownerSpriteDir, OWNER_SPRITE_MODE, pieceHeight, WALK_CANVAS } from '@/lib/room-iso';
import { PlaceFloor } from '@/lib/places';
import { DIR_LABEL } from '@/lib/room';
import { COLS, Dir, doorSide, isWalkable, PIECE_SIZE, pieceLabel, RoomDoor, RoomPiece, ROWS, STEP_MS, Tile } from '@/lib/room-walk';

// The pieces the iso Room is drawn from (brief 2026-12-21-room-isometric-brief, sections 1 to 6): diamonds,
// walls, iso boxes, door openings and mats, walkers with the owner's sprite, chips, and the diagonal D-pad.

/** How fast the owner's walk frames play while a route runs (brief section 6). */
export const SPRITE_FRAME_MS = 80;
/** How fast a Character's walk frames play while it moves. */
const CHARACTER_FRAME_MS = 100;

/** A cell's diamond as SVG points: T, R, B, L. */
const diamond = (col: number, row: number) => {
    const T = isoTop(col, row);
    return `${T.x},${T.y} ${T.x + ISO_W / 2},${T.y + ISO_H / 2} ${T.x},${T.y + ISO_H} ${T.x - ISO_W / 2},${T.y + ISO_H / 2}`;
};

/**
 * The Floor: 15 x 18 diamonds that alternate surface and surface-raised with 1px line edges, the two back
 * walls, and the door openings cut into them. The four floors keep their own marks, tokens only.
 */
export function IsoFloor({ floor, doors }: { floor: PlaceFloor | null; doors: readonly RoomDoor[] }) {
    const marks: React.ReactNode[] = [];
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
            const T = isoTop(col, row);
            const c = { x: T.x, y: T.y + ISO_H / 2 };
            marks.push(<polygon key={`d${col},${row}`} points={diamond(col, row)} fill={(col + row) % 2 === 0 ? 'var(--surface)' : 'var(--surface-raised)'} stroke="var(--line)" strokeWidth="1" />);
            if (floor === 'wood') {
                // A plank seam along the column direction, joined seam to seam across the row, plus a short end seam: Wood reads apart from Stone.
                marks.push(<line key={`w${col},${row}`} x1={c.x - 12} y1={c.y - 6} x2={c.x + 12} y2={c.y + 6} stroke="var(--line)" strokeWidth="1" />);
                marks.push(<line key={`we${col},${row}`} x1={c.x + 2} y1={c.y + 5} x2={c.x + 10} y2={c.y + 1} stroke="var(--line)" strokeWidth="1" />);
            } else if (floor === 'grass') {
                // Two short ticks per diamond.
                marks.push(<line key={`g1${col},${row}`} x1={c.x - 8} y1={c.y + 1} x2={c.x - 4} y2={c.y + 3} stroke="var(--faint)" strokeWidth="1" />);
                marks.push(<line key={`g2${col},${row}`} x1={c.x + 2} y1={c.y - 3} x2={c.x + 6} y2={c.y - 1} stroke="var(--faint)" strokeWidth="1" />);
            } else if (floor === 'rug') {
                // An inner diamond outline, quiet: the accent at a low opacity, so the rug does not compete with the sprite and the doors.
                marks.push(<polygon key={`r${col},${row}`} points={`${c.x},${c.y - 6} ${c.x + 12},${c.y} ${c.x},${c.y + 6} ${c.x - 12},${c.y}`} fill="none" stroke="var(--accent-fill)" strokeOpacity="0.3" strokeWidth="1" />);
            }
        }
    }
    // The back walls: the two far edges of the Floor, 28px high, with the door openings cut out of them.
    const farRight = isoTop(COLS, 0);
    const farLeft = isoTop(0, ROWS);
    const walls = [
        <polygon key="wall-top" points={`${ISO_ORIGIN_X},${ISO_ORIGIN_Y} ${farRight.x},${farRight.y} ${farRight.x},${farRight.y - ISO_WALL_H} ${ISO_ORIGIN_X},${ISO_ORIGIN_Y - ISO_WALL_H}`} fill="var(--surface-raised)" stroke="var(--line)" strokeWidth="1" />,
        <polygon key="wall-left" points={`${ISO_ORIGIN_X},${ISO_ORIGIN_Y} ${farLeft.x},${farLeft.y} ${farLeft.x},${farLeft.y - ISO_WALL_H} ${ISO_ORIGIN_X},${ISO_ORIGIN_Y - ISO_WALL_H}`} fill="var(--surface-raised)" stroke="var(--line)" strokeWidth="1" />,
    ];
    const openings = doors.filter((door) => doorSide(door) === 'top' || doorSide(door) === 'left').map((door) => {
        const top = doorSide(door) === 'top';
        const S = top ? isoTop(door.col, 0) : isoTop(0, door.row);
        const E = top ? isoTop(door.col + door.w, 0) : isoTop(0, door.row + door.h);
        return (
            <polygon
                key={`open-${door.col},${door.row}`}
                points={`${S.x},${S.y} ${E.x},${E.y} ${E.x},${E.y - ISO_WALL_H} ${S.x},${S.y - ISO_WALL_H}`}
                fill="var(--bg)"
                stroke={door.open ? 'var(--accent)' : 'var(--line)'}
                strokeWidth="2"
                strokeDasharray={door.open ? undefined : '4 3'}
            />
        );
    });
    return (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0" width={ISO_WORLD_W} height={ISO_WORLD_H} viewBox={`0 0 ${ISO_WORLD_W} ${ISO_WORLD_H}`} shapeRendering="crispEdges">
            {marks}
            {walls}
            {openings}
        </svg>
    );
}

/**
 * A piece of the central set: its sprite drawn 1:1 in the slot (furniture addendum, sections 1 to 4) —
 * a stored instance with its footprint swapped from the central size mirrors about the slot centre. A load
 * error falls back to the iso box below; walkable pieces draw flat, height 0, under everything.
 */
export function PieceBox({ piece, z }: { piece: RoomPiece; z: number }) {
    const walk = isWalkable(piece.piece);
    const height = walk ? 0 : pieceHeight(piece.piece);
    const { T, R, B, L, rect } = isoBox(piece, height);
    const width = rect.right - rect.left;
    const [failed, setFailed] = useState(false);
    const art = PIECE_SIZE[piece.piece] !== undefined && !failed;
    return (
        <div
            data-piece={piece.piece}
            title={pieceLabel(piece.piece)}
            aria-hidden="true"
            className="pointer-events-none absolute"
            style={{ left: rect.left, top: rect.top, width, height: rect.bottom - rect.top, zIndex: z }}
        >
            {art ? (
                // The PNG is the slot size already, so it draws 1:1 from the rect's top-left at its natural size.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/room/furniture/${piece.piece}.png`} alt="" draggable={false} onError={() => setFailed(true)} className="absolute left-0 top-0 [image-rendering:pixelated]" style={{ transform: mirroredInstance(piece) ? 'scaleX(-1)' : undefined }} />
            ) : (
                <>
                    <svg aria-hidden="true" className="absolute inset-0" width="100%" height="100%" viewBox={`${rect.left} ${rect.top} ${width} ${rect.bottom - rect.top}`} shapeRendering="crispEdges">
                        {walk ? (
                            <polygon points={`${T.x},${T.y} ${R.x},${R.y} ${B.x},${B.y} ${L.x},${L.y}`} fill="var(--surface)" stroke="var(--line)" strokeWidth="1" strokeDasharray="4 3" />
                        ) : (
                            <>
                                <polygon points={`${L.x},${L.y} ${B.x},${B.y} ${B.x},${B.y - height} ${L.x},${L.y - height}`} fill="var(--surface)" stroke="var(--line)" strokeWidth="1" />
                                <polygon points={`${B.x},${B.y} ${R.x},${R.y} ${R.x},${R.y - height} ${B.x},${B.y - height}`} fill="var(--bg)" stroke="var(--line)" strokeWidth="1" />
                                <polygon points={`${T.x},${T.y - height} ${R.x},${R.y - height} ${B.x},${B.y - height} ${L.x},${L.y - height}`} fill="var(--surface-raised)" stroke="var(--line)" strokeWidth="1" />
                            </>
                        )}
                    </svg>
                    <div className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 overflow-hidden text-center text-xs leading-tight text-muted" style={{ left: (T.x + B.x) / 2 - rect.left, top: (T.y + B.y) / 2 - height - rect.top, maxWidth: width - 6 }}>
                        <span className="block truncate whitespace-nowrap">{pieceLabel(piece.piece)}</span>
                    </div>
                </>
            )}
        </div>
    );
}

/** Which way a door's arrow points on screen: out of the room, along its edge. */
const OUT_ARROW: Record<'top' | 'bottom' | 'left' | 'right', string> = { top: '↗', bottom: '↙', left: '↖', right: '↘' };

/** A door: an opening cut in a back wall, or a mat on the Floor at a near edge; open shows the way, closed a padlock. */
export function DoorBox({ door }: { door: RoomDoor }) {
    const side = doorSide(door);
    const open = door.open;
    const glyph = open ? <span className="text-lg leading-none font-bold">{OUT_ARROW[side]}</span> : <LockIcon size={16} className="text-faint" />;
    if (side === 'top' || side === 'left') {
        // The opening's span along the wall, drawn as its own box so the glyph can sit in it.
        const S = side === 'top' ? isoTop(door.col, 0) : isoTop(0, door.row);
        const E = side === 'top' ? isoTop(door.col + door.w, 0) : isoTop(0, door.row + door.h);
        const left = Math.min(S.x, E.x);
        const top = S.y - ISO_WALL_H;
        return (
            <div data-door={door.toPlaceId} data-open={open ? 'true' : 'false'} aria-hidden="true" className={`pointer-events-none absolute z-[3] grid place-items-center ${open ? 'text-accent' : 'text-faint'}`} style={{ left, top, width: Math.max(Math.abs(E.x - S.x), 24), height: E.y - top }}>
                {glyph}
            </div>
        );
    }
    // A near edge: a mat on the door's own cells.
    const { T, R, B, L, rect } = isoBox(door);
    const c = { x: (T.x + B.x) / 2, y: (T.y + B.y) / 2 };
    const mat = (p: { x: number; y: number }) => `${c.x + (p.x - c.x) * 0.55},${c.y + (p.y - c.y) * 0.55}`;
    return (
        <div data-door={door.toPlaceId} data-open={open ? 'true' : 'false'} aria-hidden="true" className="pointer-events-none absolute z-[3]" style={{ left: rect.left, top: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top }}>
            <svg aria-hidden="true" className="absolute inset-0" width="100%" height="100%" viewBox={`${rect.left} ${rect.top} ${rect.right - rect.left} ${rect.bottom - rect.top}`} shapeRendering="crispEdges">
                <polygon points={`${mat(T)} ${mat(R)} ${mat(B)} ${mat(L)}`} fill="none" stroke={open ? 'var(--accent)' : 'var(--line)'} strokeWidth="2" strokeDasharray={open ? undefined : '4 3'} />
            </svg>
            <div className={`absolute inset-0 grid place-items-center ${open ? 'text-accent' : 'text-faint'}`}>{glyph}</div>
        </div>
    );
}

const WALKER_MOVE = `left ${STEP_MS}ms linear, top ${STEP_MS}ms linear`;

/**
 * One walker: a 64px box whose bottom (2px under the cell centre) is the feet. The letter badge hangs
 * from that point; the owner's sprite fills the box and anchors by its own feet (brief sections 2 and 6).
 */
export function Walker({ col, row, facing, owner, name, z, children }: { col: number; row: number; facing: Dir; owner?: boolean; name?: string; z: number; children: ReactNode }) {
    const centre = isoCentre({ col, row });
    return (
        <div
            data-walker={owner ? 'owner' : name}
            data-tile={`${col},${row}`}
            data-facing={facing}
            aria-hidden="true"
            className="pointer-events-none absolute motion-reduce:!transition-none"
            style={{ left: centre.x - ISO_SPRITE / 2, top: centre.y + 2 - ISO_SPRITE, width: ISO_SPRITE, height: ISO_SPRITE, zIndex: z, transition: WALKER_MOVE }}
        >
            <span aria-hidden="true" className="absolute rounded-full" style={{ left: ISO_SPRITE / 2 - 10, top: ISO_SPRITE - 5, width: 20, height: 10, background: 'color-mix(in srgb, var(--line) 40%, transparent)' }} />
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

/** Hangs a badge above the walker's feet, so its bottom centre is the feet. */
export function BadgeStand({ children }: { children: ReactNode }) {
    return (
        <span className="absolute -translate-x-1/2 -translate-y-full" style={{ left: ISO_SPRITE / 2, top: ISO_SPRITE }}>
            {children}
        </span>
    );
}

/** The owner's own sprite, at an exact half scale, anchored by the feet; a bad frame falls back to the badge. */
export function OwnerSprite({ facing, walking, frame, onFail }: { facing: Dir; walking: boolean; frame: number; onFail(): void }) {
    const dir = ownerSpriteDir(facing, OWNER_SPRITE_MODE);
    const mirrored = walking ? mirroredWalkDir(dir) : null;
    // A mirrored walk (south-west) draws the borrowed frames at the borrowed canvas's own size and feet row.
    const walkDir = mirrored ?? dir;
    const canvas = walking ? (WALK_CANVAS[walkDir] ?? { drawn: ISO_SPRITE, feetY: OWNER_FEET_Y }) : { drawn: ISO_SPRITE, feetY: OWNER_FEET_Y };
    const src = walking
        ? `/room/owner/walk/${walkDir}/frame_${String(frame).padStart(3, '0')}.png`
        : `/room/owner/rotations/${dir}.png`;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt=""
            draggable={false}
            aria-hidden="true"
            onError={onFail}
            className="pointer-events-none absolute [image-rendering:pixelated]"
            style={{ left: ISO_SPRITE / 2 - canvas.drawn / 2, top: ISO_SPRITE - canvas.feetY, width: canvas.drawn, height: canvas.drawn, transform: mirrored ? 'scaleX(-1)' : undefined }}
        />
    );
}

/** Who a Character is on the Floor: its own sprite when it has one, else its letter badge. */
export function CharacterStand({ name, facing, walking }: { name: string; facing: Dir; walking: boolean }) {
    const sprite = characterSprite(name);
    const letter = (
        <BadgeStand>
            <CharacterLetter name={name} />
        </BadgeStand>
    );
    return sprite ? <CharacterSprite sprite={sprite} facing={facing} walking={walking} fallback={letter} /> : letter;
}

/** A Character's own sprite, the owner's size and feet. It keeps its own frame clock; until every file is in, or when one is bad, the fallback. */
function CharacterSprite({ sprite, facing, walking, fallback }: { sprite: string; facing: Dir; walking: boolean; fallback: ReactNode }) {
    const ready = useSpriteReady(() => warmCharacterSprite(sprite));
    const [failed, setFailed] = useState(false);
    const [frame, setFrame] = useState(0);
    useEffect(() => {
        if (!walking) return;
        const timer = setInterval(() => setFrame((old) => (old + 1) % CHARACTER_WALK_FRAMES), CHARACTER_FRAME_MS);
        return () => {
            clearInterval(timer);
            setFrame(0);
        };
    }, [walking]);
    if (!ready || failed) return fallback;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={characterSpriteFile(sprite, facing, walking ? frame : null)}
            alt=""
            draggable={false}
            aria-hidden="true"
            onError={() => setFailed(true)}
            className="pointer-events-none absolute left-0 [image-rendering:pixelated]"
            style={{ top: ISO_SPRITE - OWNER_FEET_Y, width: ISO_SPRITE, height: ISO_SPRITE }}
        />
    );
}

/** The 28 x 14 accent ring at the owner's feet, drawn only with the ghost (brief section 2). */
export function GhostRing() {
    return (
        <svg aria-hidden="true" className="pointer-events-none absolute" width="28" height="14" style={{ left: ISO_SPRITE / 2 - 14, top: ISO_SPRITE - 7 }}>
            <ellipse cx="14" cy="7" rx="13" ry="6" fill="none" stroke="var(--accent)" strokeWidth="2" />
        </svg>
    );
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** A chip over a cell or a piece's top face: the same words as the live region, above it, or below near the world's top. */
export function TileChip({ tile, piece, text, more, owner }: { tile: { col: number; row: number }; piece?: { w: number; h: number; height: number }; text: string; more?: string; owner?: { x: number; headY: number } }) {
    const height = piece?.height ?? 0;
    const { T, B, rect } = isoBox(piece ? { col: tile.col, row: tile.row, w: piece.w, h: piece.h } : { col: tile.col, row: tile.row }, height);
    const centreX = (T.x + B.x) / 2;
    const topFaceY = (T.y + B.y) / 2 - height;
    const above = topFaceY - 44 >= 0;
    let top = above ? topFaceY - 4 : B.y + 4;
    // Near the owner, the chip lifts above the sprite's head, so it never covers the owner (Nao round 1, FIX2).
    if (above && owner && Math.abs(centreX - owner.x) < 120) top = Math.min(top, owner.headY);
    return (
        <div
            data-chip=""
            aria-hidden="true"
            className="pointer-events-none absolute z-[90] flex w-max max-w-44 flex-col rounded-md border border-line bg-surface px-2 py-1 text-center text-xs leading-snug font-semibold text-text shadow-md"
            style={{ left: clamp(centreX, 90, ISO_WORLD_W - 90), top, transform: `translate(-50%, ${above ? '-100%' : '0'})` }}
        >
            <span>{text}</span>
            {more && <span className="text-sm font-normal text-muted">{more}</span>}
        </div>
    );
}

/** The tap ring: 120ms on the tapped cell, as its diamond. */
export function TapRing({ tile }: { tile: Tile }) {
    const { T, L, rect } = isoBox(tile);
    return (
        <svg data-tap-ring="" aria-hidden="true" className="pointer-events-none absolute z-[50]" width={ISO_W} height={ISO_H} style={{ left: rect.left, top: T.y }} shapeRendering="crispEdges">
            <polygon points={`${ISO_W / 2},0 ${ISO_W},${ISO_H / 2} ${ISO_W / 2},${ISO_H} 0,${ISO_H / 2}`} fill="none" stroke="var(--accent)" strokeWidth="2" />
        </svg>
    );
}

const KEYS: Array<{ dir: Dir; place: string; glyph: string; title: string }> = [
    { dir: 'up', place: 'col-start-2 row-start-1', glyph: '↗', title: 'Toward the back right' },
    { dir: 'right', place: 'col-start-2 row-start-2', glyph: '↘', title: 'Toward the front right' },
    { dir: 'down', place: 'col-start-1 row-start-2', glyph: '↙', title: 'Toward the front left' },
    { dir: 'left', place: 'col-start-1 row-start-1', glyph: '↖', title: 'Toward the back left' },
];

/** The D-pad: four 44px buttons on a diamond's corners (92 x 92, so it is never taller than the old 3 x 3). A press steps once; holding steps every 160ms. */
export function DPad({ onStep, disabled }: { onStep(dir: Dir): void; disabled?: boolean }) {
    const timer = useRef<ReturnType<typeof setInterval> | null>(null);
    const stop = () => {
        if (timer.current) clearInterval(timer.current);
        timer.current = null;
    };
    useEffect(() => stop, []);
    return (
        <div role="group" aria-label="Walk" data-dpad="" className="grid flex-none grid-cols-[repeat(2,44px)] grid-rows-[repeat(2,44px)] gap-1">
            {KEYS.map(({ dir, place, glyph, title }) => (
                <button
                    key={dir}
                    type="button"
                    disabled={disabled}
                    aria-label={DIR_LABEL[dir]}
                    title={title}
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

/** Every sprite file the Room draws with, preloaded once (brief section 6). */
const SPRITE_FILES: readonly string[] = [
    ...['north-east', 'south-east', 'south-west', 'north-west'].map((dir) => `/room/owner/rotations/${dir}.png`),
    ...['north-east', 'south-east', 'north-west'].flatMap((dir) => Array.from({ length: 8 }, (_, frame) => `/room/owner/walk/${dir}/frame_${String(frame).padStart(3, '0')}.png`)),
];

/** Loads every file at once, with a 2s cap: false when one is missing or late. */
function loadSprite(files: readonly string[]): Promise<boolean> {
    return (async () => {
        let all = false;
        try {
            await Promise.race([
                Promise.all(
                    files.map(
                        (src) =>
                            new Promise<void>((resolve, reject) => {
                                const img = new Image();
                                img.onload = () => resolve();
                                img.onerror = () => reject(new Error(src));
                                img.src = src;
                            }),
                    ),
                ).then(() => {
                    all = true;
                }),
                new Promise((resolve) => setTimeout(resolve, 2000)),
            ]);
        } catch {
            return false;
        }
        return all;
    })();
}

let warmed: Promise<boolean> | null = null;

/** Warms the owner's sprite once. After the cap the badge is the fallback for the session, with no retry. */
export function warmOwnerSprite(): Promise<boolean> {
    warmed ??= loadSprite(SPRITE_FILES);
    return warmed;
}

const warmedCharacters = new Map<string, Promise<boolean>>();

/** The same for one Character's sprite, asked for only by a Room where that Character is, and after the owner's load is over: it never slows that one down. */
function warmCharacterSprite(sprite: string): Promise<boolean> {
    let loading = warmedCharacters.get(sprite);
    if (!loading) {
        loading = warmOwnerSprite().then(() => loadSprite(characterSpriteFiles(sprite)));
        warmedCharacters.set(sprite, loading);
    }
    return loading;
}

/** Whether a sprite is ready to draw (its preload finished in time). Asks once, when what draws it appears. */
function useSpriteReady(warm: () => Promise<boolean>): boolean {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        let on = true;
        void warm().then((ok) => {
            if (on) setReady(ok);
        });
        return () => {
            on = false;
        };
        // Once: a walker keeps its sprite for as long as it is drawn.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return ready;
}

/** Whether the owner's sprite is ready to draw. */
export const useOwnerSprite = (): boolean => useSpriteReady(warmOwnerSprite);

'use client';

import Link from 'next/link';
import { KeyboardEvent, PointerEvent, useEffect, useRef, useState } from 'react';

import { ChevronLeftIcon } from '@/components/icons';
import { TerrainLayer } from '@/components/map/terrain-layer';
import { Brush, BRUSHES, cellAtPoint, COLS, Grid, grassGrid, MAP_H, MAP_W, paintLine, ROWS, sameGrid } from '@/lib/terrain';
import { CELL_PX } from '@/lib/terrain-resolve';

// The Terrain editor (CONTEXT.md, "Terrain"): pick Grass, Water or Road and drag over the cells.
// Grass is the eraser. Water and Road never touch (the Grass Buffer): a stroke that would make them
// touch skips that cell and says why. Nothing is saved until Save.

const GRID_LINES = {
    backgroundImage: `linear-gradient(to right, color-mix(in srgb, var(--text) 14%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--text) 14%, transparent) 1px, transparent 1px)`,
    backgroundSize: `${CELL_PX}px ${CELL_PX}px`,
} as const;

export const BUFFER_NOTE = 'Water and Road cannot touch. Leave a Grass cell between them.';

export interface TerrainEditorProps {
    storyId: string;
    /** The Terrain as last saved (all Grass when none). */
    saved: Grid;
    /** Saves the grid; rejects with a message to show. */
    onSave(grid: Grid): Promise<void>;
}

type Phase = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string };

export function TerrainEditor({ storyId, saved, onSave }: TerrainEditorProps) {
    const [grid, setGrid] = useState<Grid>(saved);
    const [base, setBase] = useState<Grid>(saved);
    const [brush, setBrush] = useState<Brush>('w');
    const [mode, setMode] = useState<'paint' | 'move'>('paint');
    const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
    const [blocked, setBlocked] = useState(false);
    const [cursor, setCursor] = useState<[number, number]>([0, 0]);
    const gridRef = useRef(grid);
    gridRef.current = grid;
    const last = useRef<[number, number] | null>(null);
    const canvas = useRef<HTMLDivElement>(null);

    const dirty = !sameGrid(grid, base);

    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);

    const apply = (from: [number, number], to: [number, number]) => {
        const result = paintLine(gridRef.current, from, to, brush);
        if (result.changed) {
            gridRef.current = result.grid;
            setGrid(result.grid);
            setPhase({ kind: 'idle' });
        }
        setBlocked(result.blocked);
    };

    const pointCell = (event: PointerEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        return cellAtPoint(event.clientX - box.left, event.clientY - box.top);
    };

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        if (mode !== 'paint' || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const cell = pointCell(event);
        if (!cell) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        last.current = cell;
        setCursor(cell);
        apply(cell, cell);
    };
    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        if (!last.current) return;
        const cell = pointCell(event);
        if (!cell || (cell[0] === last.current[0] && cell[1] === last.current[1])) return;
        apply(last.current, cell);
        last.current = cell;
        setCursor(cell);
    };
    const onPointerEnd = () => {
        last.current = null;
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const move = step[event.key];
        if (move) {
            event.preventDefault();
            setCursor(([x, y]) => [Math.min(COLS - 1, Math.max(0, x + move[0])), Math.min(ROWS - 1, Math.max(0, y + move[1]))]);
        } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            apply(cursor, cursor);
        }
    };

    const save = async () => {
        const sending = gridRef.current;
        setPhase({ kind: 'saving' });
        try {
            await onSave(sending);
            setBase(sending);
            setPhase({ kind: 'saved' });
        } catch (error) {
            setPhase({ kind: 'failed', message: error instanceof Error && error.message ? error.message : 'Could not save the Terrain.' });
        }
    };

    const clear = () => {
        const plain = grassGrid();
        gridRef.current = plain;
        setGrid(plain);
        setBlocked(false);
        setPhase({ kind: 'idle' });
    };

    const status = phase.kind === 'saving' ? 'Saving…' : dirty ? 'Unsaved changes' : phase.kind === 'saved' ? 'Saved' : 'No changes';

    return (
        <main className="mx-auto w-full max-w-[45rem]">
            <header className="flex items-center gap-2 max-lg:-mx-2">
                <Link href={`/stories/${storyId}/map`} className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text" aria-label="Back to the World Map">
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                <h1 className="m-0 min-w-0 flex-1 truncate text-xl font-semibold not-italic">Terrain</h1>
            </header>

            <div className="my-3 flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Brush" className="flex flex-none rounded-full border border-field-line p-0.5">
                    {BRUSHES.map(({ letter, label }) => (
                        <button
                            key={letter}
                            type="button"
                            aria-pressed={brush === letter}
                            data-brush={letter}
                            className="bare-button press focus-ring min-h-11 min-w-16 cursor-pointer rounded-full px-3 text-sm font-semibold text-text aria-pressed:bg-accent-fill aria-pressed:text-accent-text"
                            onClick={() => setBrush(letter)}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <div role="group" aria-label="Touch" className="flex flex-none rounded-full border border-field-line p-0.5">
                    {(['paint', 'move'] as const).map((one) => (
                        <button
                            key={one}
                            type="button"
                            aria-pressed={mode === one}
                            className="bare-button press focus-ring min-h-11 min-w-16 cursor-pointer rounded-full px-3 text-sm font-semibold text-text aria-pressed:bg-accent-fill aria-pressed:text-accent-text"
                            onClick={() => setMode(one)}
                        >
                            {one === 'paint' ? 'Paint' : 'Move'}
                        </button>
                    ))}
                </div>
            </div>

            {/* The notices have their own room under the controls, outside the canvas: always in view, never under the tab bar, and the canvas does not move when they appear. */}
            <div className="mb-3 min-h-[4.5rem]">
                {blocked && (
                    <p role="alert" data-terrain-blocked="" className="notice !m-0">
                        {BUFFER_NOTE}
                    </p>
                )}
                {phase.kind === 'failed' && (
                    <p role="alert" data-terrain-error="" className={`notice !mb-0 ${blocked ? '!mt-2' : '!mt-0'}`}>
                        {phase.message}
                    </p>
                )}
            </div>

            <div data-terrain-window="" className="relative mx-auto w-full max-w-[642px] overflow-auto overscroll-contain rounded-lg border border-line bg-surface-raised pointer-coarse:[-ms-overflow-style:none] pointer-coarse:[scrollbar-width:none] pointer-coarse:[&::-webkit-scrollbar]:hidden" style={{ maxHeight: 'min(802px, calc(100svh - 18.5rem))' }}>
                <div
                    ref={canvas}
                    role="application"
                    aria-label={`Terrain, ${COLS} by ${ROWS} cells. Arrow keys move, Enter paints ${BRUSHES.find((one) => one.letter === brush)?.label}.`}
                    tabIndex={0}
                    data-terrain-canvas=""
                    data-cells={COLS * ROWS}
                    className="focus-ring relative select-none"
                    style={{ width: MAP_W, height: MAP_H, touchAction: mode === 'paint' ? 'none' : 'auto', cursor: mode === 'paint' ? 'crosshair' : 'grab' }}
                    onPointerDown={onPointerDown}
                    onDragStart={(event) => event.preventDefault()}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerEnd}
                    onPointerCancel={onPointerEnd}
                    onKeyDown={onKeyDown}
                >
                    <TerrainLayer grid={grid} />
                    <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={GRID_LINES} />
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute border-2 border-accent"
                        style={{ left: cursor[0] * CELL_PX, top: cursor[1] * CELL_PX, width: CELL_PX, height: CELL_PX }}
                    />
                </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" className="button" disabled={!dirty || phase.kind === 'saving'} aria-busy={phase.kind === 'saving' ? true : undefined} onClick={save}>
                    Save
                </button>
                <button type="button" className="button button-quiet !ml-0" disabled={phase.kind === 'saving'} onClick={clear}>
                    Clear to Grass
                </button>
                <p role="status" data-terrain-status="" className="m-0 text-sm text-muted">
                    {status}
                </p>
            </div>
        </main>
    );
}

'use client';

import { memo, useEffect, useMemo, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { grassGrid } from '@/lib/terrain';
import { MapTerrain, terrainPath } from '@/lib/terrain-api';
import { buildTerrainIndex, CELL_PX, resolveDisplayGrid, TerrainIndexes, TerrainSet, TileResolution } from '@/lib/terrain-resolve';

// The Terrain under the Places (CONTEXT.md, "Terrain"). A dual grid: the 20 x 25 cells are drawn as
// 21 x 26 = 546 tiles, each centred on the corner of four cells, 32px, cut from the pinned atlas.
// DOM and CSS only; it never takes a pointer, so the Places above it stay tappable.

const ROOT = '/tiles/map/v1';
const SETS: { set: TerrainSet; folder: string }[] = [
    { set: 'water', folder: 'water-grass-pro-r2' },
    { set: 'road', folder: 'grass-road-pro' },
];

const atlasUrl = (set: TerrainSet) => `${ROOT}/${SETS.find((one) => one.set === set)?.folder ?? SETS[0].folder}/tileset-128x128.png`;

let indexes: Promise<TerrainIndexes> | null = null;

/** The tile tables of the Water and Road sets, read once per page load; a failure is tried again next time. */
function loadIndexes(): Promise<TerrainIndexes> {
    if (indexes) return indexes;
    indexes = Promise.all(
        SETS.map(async ({ set, folder }) => {
            const response = await fetch(`${ROOT}/${folder}/metadata.json`);
            if (!response.ok) throw new Error(`terrain metadata ${response.status}`);
            return [set, buildTerrainIndex(await response.json())] as const;
        }),
    ).then(
        (pairs) => Object.fromEntries(pairs) as TerrainIndexes,
        (error: unknown) => {
            indexes = null;
            throw error;
        },
    );
    return indexes;
}

/** The tile tables, or null until they are read (or when they cannot be: the Map then shows plain ground). */
export function useTerrainIndexes(): TerrainIndexes | null {
    const [ready, setReady] = useState<TerrainIndexes | null>(null);
    useEffect(() => {
        let cancelled = false;
        loadIndexes().then(
            (value) => !cancelled && setReady(value),
            () => undefined,
        );
        return () => {
            cancelled = true;
        };
    }, []);
    return ready;
}

const Tile = memo(function Tile({ col, row, set, x, y }: { col: number; row: number; set: TerrainSet; x: number; y: number }) {
    return (
        <span
            data-terrain-tile=""
            className="absolute block"
            style={{
                left: col * CELL_PX - CELL_PX / 2,
                top: row * CELL_PX - CELL_PX / 2,
                width: CELL_PX,
                height: CELL_PX,
                backgroundImage: `url(${atlasUrl(set)})`,
                backgroundPosition: `-${x}px -${y}px`,
                imageRendering: 'pixelated',
            }}
        />
    );
});

const setOf = (tile: TileResolution): TerrainSet => (tile.set === 'road' ? 'road' : 'water');

/** The ground of the Map for a grid of 25 rows of 20 letters. Fills its positioned parent; takes no pointer. */
export function TerrainLayer({ grid }: { grid: readonly string[] }) {
    const tables = useTerrainIndexes();
    const display = useMemo(() => (tables ? resolveDisplayGrid(grid, tables) : null), [grid, tables]);
    if (!display || display.tiles.length === 0) return null;
    return (
        <div aria-hidden="true" data-terrain-layer="" className="pointer-events-none absolute inset-0 overflow-hidden">
            {display.tiles.map((tile, index) =>
                tile.box ? <Tile key={index} col={index % display.cols} row={Math.floor(index / display.cols)} set={setOf(tile)} x={tile.box.x} y={tile.box.y} /> : null,
            )}
        </div>
    );
}

/** The saved Terrain of a Story under its Places. With none saved (or while loading, or if loading fails) it is plain Grass, as in the editor; nothing is written. */
const GRASS = grassGrid();

export function StoryTerrain({ storyId }: { storyId: number | string }) {
    const query = useApiQuery<MapTerrain>(terrainPath(storyId));
    const saved = query.status === 'ready' && query.data.saved;
    return <TerrainLayer grid={saved ? query.data.grid : GRASS} />;
}

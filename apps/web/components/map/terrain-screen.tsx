'use client';

import Link from 'next/link';
import { useState } from 'react';

import { ApiError } from '@/lib/api';
import { useApiQuery } from '@/components/connection';
import { TerrainEditor } from '@/components/map/terrain-editor';
import { isValidGrid, grassGrid } from '@/lib/terrain';
import { MapTerrain, saveTerrain, terrainPath } from '@/lib/terrain-api';

/** Loads the Story's Terrain, then shows the editor. Loading and error states live here. */
export function TerrainScreen({ storyId }: { storyId: string }) {
    const query = useApiQuery<MapTerrain>(terrainPath(storyId));
    const [reset, setReset] = useState(false);

    if (query.status === 'loading') {
        return (
            <main className="mx-auto w-full max-w-[45rem]">
                <p role="status" className="m-0 text-muted">
                    Loading the Terrain…
                </p>
            </main>
        );
    }
    if (query.status === 'error') {
        return (
            <main className="mx-auto grid w-full max-w-[45rem] gap-3">
                <p role="alert" className="notice m-0">
                    Could not load the Terrain.
                </p>
                <div className="flex gap-3">
                    <button type="button" className="button" onClick={query.retry}>
                        Try again
                    </button>
                    <Link href={`/stories/${storyId}/map`} className="button button-quiet">
                        Back to the World Map
                    </Link>
                </div>
            </main>
        );
    }

    const loaded = query.data.grid;
    if (!isValidGrid(loaded) && !reset) {
        return (
            <main className="mx-auto grid w-full max-w-[45rem] gap-3">
                <p role="alert" className="notice m-0">
                    The saved Terrain is not valid, so it cannot be edited. You can start again from Grass.
                </p>
                <button type="button" className="button w-full sm:w-auto sm:self-start" onClick={() => setReset(true)}>
                    Start from Grass
                </button>
            </main>
        );
    }

    return (
        <TerrainEditor
            storyId={storyId}
            saved={reset ? grassGrid() : loaded}
            onSave={async (grid) => {
                try {
                    await saveTerrain(storyId, grid);
                } catch (error) {
                    if (error instanceof ApiError && error.code === '422.003.178') throw new Error('Water and Road cannot touch. Leave a Grass cell between them.');
                    throw error;
                }
            }}
        />
    );
}

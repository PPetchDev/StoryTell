import { apiSend } from '@/lib/api';
import { Grid } from '@/lib/terrain';

// The Map's Terrain on the API (apps/api, API-contract.md "Map Terrain API contract (M3)").
// Paths have no /api prefix: apiFetch adds it.

export interface MapTerrain {
    storyId: number;
    /** 25 strings of 20 letters from g, w, r. All Grass when nothing is saved. */
    grid: string[];
    saved: boolean;
    updatedAt: string | null;
}

export const terrainPath = (storyId: number | string) => `/stories/${storyId}/map/terrain`;

export function saveTerrain(storyId: number | string, grid: Grid): Promise<MapTerrain> {
    return apiSend<MapTerrain>('PUT', terrainPath(storyId), { grid });
}

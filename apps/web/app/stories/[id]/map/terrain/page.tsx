'use client';

import { use } from 'react';

import { TerrainScreen } from '@/components/map/terrain-screen';

/** Paint the Terrain of a Story's Map (CONTEXT.md, "Terrain"). */
export default function TerrainPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    return <TerrainScreen storyId={id} />;
}

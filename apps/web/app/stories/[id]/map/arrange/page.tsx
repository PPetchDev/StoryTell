'use client';

import { use } from 'react';

import { ArrangeMap } from '@/components/map/arrange-screen';

/** Arrange the Map of a Story (CONTEXT.md, "Map"): where each Place sits, and its Floor. */
export default function ArrangePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    return <ArrangeMap storyId={id} />;
}

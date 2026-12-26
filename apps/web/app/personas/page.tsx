'use client';

import { useEffect, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { PictureCreditBand } from '@/components/low-credit';
import { PersonaList } from '@/components/personas/persona-list';
import { ErrorState, Loading } from '@/components/query-state';
import { STICKY_HEADER } from '@/components/settings/sticky-header';
import { useAutosave } from '@/components/story-editor/autosave';
import { SaveStatus } from '@/components/story-editor/save-status';
import { PersonaList as PersonaListResponse } from '@/lib/persona';
import { personasHelperSeen } from '@/lib/personas-helper';

/**
 * The line under the title (brief 2026-12-08-personas-gallery, 3.1): the first time this device
 * shows the page it also says what a Role is; afterwards the short one. Not a dialog, nothing to close.
 */
function Helper() {
    const [firstVisit, setFirstVisit] = useState(false);
    useEffect(() => {
        // Read once the page is on screen, and only ever turned on, so a second run in development keeps it.
        if (!personasHelperSeen.get()) {
            setFirstVisit(true);
            personasHelperSeen.set(true);
        }
    }, []);
    return (
        <p className="muted">
            {firstVisit
                ? "Who you play as in a Chat. Wear a Persona instead of the Story's Role, the person the Story says you play."
                : "Who you play as in a Chat, instead of the Story's Role."}
        </p>
    );
}

export default function PersonasPage() {
    const personas = useApiQuery<PersonaListResponse>('/personas');
    const autosave = useAutosave();

    return (
        <main>
            <div className={STICKY_HEADER}>
                <h1>Personas</h1>
                {personas.status === 'ready' && (
                    <div className="flex items-center gap-2">
                        <SaveStatus state={autosave.state} />
                    </div>
                )}
            </div>
            <Helper />
            <PictureCreditBand usedUpToo className="mb-4" />
            {personas.status === 'loading' && <Loading label="Loading Personas…" />}
            {personas.status === 'error' && <ErrorState title="Couldn't load your Personas." error={personas.error} onRetry={personas.retry} />}
            {personas.status === 'ready' && <PersonaList initial={personas.data.personas} autosave={autosave} />}
        </main>
    );
}

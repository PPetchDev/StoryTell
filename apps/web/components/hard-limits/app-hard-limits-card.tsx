'use client';

import { useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ErrorState, Loading } from '@/components/query-state';
import type { Autosave } from '@/components/story-editor/autosave';
import { apiSend } from '@/lib/api';
import type { HardLimitsAnswer } from '@/lib/story';
import { SettingsCard } from '@/components/settings/settings-card';
import { HardLimitsBox } from './hard-limits-box';

const keepTyped = () => {};

/** Settings' "Hard limits" card: what the Narrator never writes, in every Story you play (.scratch/hard-limits/spec.md). */
export function AppHardLimitsCard({ autosave }: { autosave: Autosave }) {
    const limits = useApiQuery<HardLimitsAnswer>('/hard-limits');
    const [typed, setTyped] = useState<string | null>(null);
    const text = typed ?? (limits.status === 'ready' ? limits.data.hardLimits : null);
    return (
        <SettingsCard foldKey="settings:hard-limits" title="Hard limits" ariaLabel="Hard limits" summary={text === null ? undefined : text.trim() === '' ? 'None' : text.trim()}>
            <p className="muted">Holds in every Story you play.</p>
            {limits.status === 'loading' && <Loading label="Loading Hard limits…" lines={2} />}
            {limits.status === 'error' && <ErrorState title="Couldn't load the Hard limits." error={limits.error} onRetry={limits.retry} />}
            {limits.status === 'ready' && (
                <HardLimitsBox
                    label="Hard limits"
                    initial={limits.data.hardLimits}
                    onText={setTyped}
                    onSave={(text) =>
                        autosave.queue<HardLimitsAnswer>('hardLimits.account', () => apiSend<HardLimitsAnswer>('PUT', '/hard-limits', { text }), keepTyped)
                    }
                />
            )}
        </SettingsCard>
    );
}

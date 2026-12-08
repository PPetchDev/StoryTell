'use client';

import { useId, useState } from 'react';

import { FIELD_INPUT } from '@/components/story-editor/fields';

/** The most characters one Hard limits text may hold, the same cap as the Author's note (.scratch/hard-limits/spec.md). */
export const HARD_LIMITS_MAX = 1_000;

/**
 * One Hard limits textarea with its "N / 1,000" count. It keeps its own text and calls `onSave` on
 * every change (the caller's autosave debounces); a longer paste is cut at the cap by the browser.
 */
export function HardLimitsBox({ label, initial, onSave, onText }: { label: string; initial: string; onSave: (text: string) => void; onText?: (text: string) => void }) {
    const [value, setValue] = useState(initial);
    const countId = useId();
    return (
        <div className="grid gap-1">
            <textarea
                className={`${FIELD_INPUT} min-h-28 resize-y leading-[1.4]`}
                aria-label={label}
                aria-describedby={countId}
                placeholder={"Never write a character's death.\nKeep children out of every scene."}
                value={value}
                rows={5}
                maxLength={HARD_LIMITS_MAX}
                onChange={(event) => {
                    setValue(event.target.value);
                    onSave(event.target.value);
                    onText?.(event.target.value);
                }}
            />
            <span id={countId} className="justify-self-end text-sm text-muted tabular-nums">
                {value.length.toLocaleString('en-US')} / {HARD_LIMITS_MAX.toLocaleString('en-US')}
            </span>
        </div>
    );
}

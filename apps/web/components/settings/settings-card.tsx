'use client';

import { ReactNode, useId } from 'react';

import { FoldTitle, useFoldedState } from '@/components/fold/fold-button';
import { useWideScreen } from '@/lib/use-wide-screen';

interface SettingsCardProps {
    /** The card's key in the per-device fold store, e.g. `settings:people`. */
    foldKey: string;
    title: string;
    /** The card's accessible name when it differs from its heading. */
    ariaLabel?: string;
    /** The id of the heading, when something points at it. */
    headingId?: string;
    /** The one line under the title while the card is folded (brief 2026-12-08-settings-usage, 4.4). */
    summary?: ReactNode;
    children: ReactNode;
}

/**
 * A Settings card that folds on a phone: a 56px closed row, its title and one summary line, and
 * the card's body behind it (brief 2026-12-08-settings-usage, 4.4). From 1024px the card stays
 * open, with its plain title as before. The body stays in the page when folded, so what it holds
 * (an autosave in flight) keeps working.
 */
export function SettingsCard({ foldKey, title, ariaLabel, headingId, summary, children }: SettingsCardProps) {
    const bodyId = useId();
    const wide = useWideScreen();
    const folded = useFoldedState(foldKey, true);
    return (
        <section className="card" aria-label={ariaLabel} aria-labelledby={ariaLabel ? undefined : headingId}>
            {wide ? (
                <h3 id={headingId} className="card-title">
                    {title}
                </h3>
            ) : (
                <div className="flex min-h-14 flex-col justify-center">
                    <FoldTitle
                        foldKey={foldKey}
                        controls={bodyId}
                        as="h3"
                        id={headingId}
                        startsFolded
                        className="card-title mb-0"
                    >
                        {title}
                    </FoldTitle>
                    {summary && folded && (
                        <p className="m-0 line-clamp-2 pb-1 text-sm text-muted [overflow-wrap:anywhere]">{summary}</p>
                    )}
                </div>
            )}
            <div id={bodyId} hidden={!wide && folded} className={wide ? undefined : 'mt-2'}>
                {children}
            </div>
        </section>
    );
}

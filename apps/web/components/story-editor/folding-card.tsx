'use client';

import { Children, cloneElement, isValidElement, ReactElement, ReactNode, useContext, useId } from 'react';

import { FoldTitle, useFoldedState } from '@/components/fold/fold-button';
import { isFolded, setFolded } from '@/lib/folds';
import { FieldMarksContext } from './field-marks';
import { ConfirmButton, Toolbar } from './fields';

/** An editor card: the surface, rounded, with room round its fields. Wider padding on a desktop. */
export const EDITOR_CARD = 'mb-4 rounded-xl bg-surface px-4.5 py-4 lg:px-7 lg:py-6';

/** A boxed group of fields inside a card (Example lines, Expressions, the Reference image). */
export const SUBSECTION = 'mx-0 my-3 min-w-0 rounded-sm border border-line px-3 pt-2 pb-3';
export const SUBSECTION_LEGEND = 'px-1 text-md font-semibold text-muted';

/** A small quiet note under a tab's title or inside a card. */
export const NOTE = 'mt-0 mb-3 text-md text-muted';

/**
 * The fold button of the card named `label` ("Character 2"), for focus to land on after the card
 * before it was removed (audit H2).
 */
export function cardToggle(label: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`section[aria-label="${label}"] [aria-expanded]`);
}

interface FoldingCardProps {
    /** The card's key in the per-device fold store, e.g. `character:12`. */
    foldKey: string;
    /** The card's accessible name, e.g. "Character 1". */
    label: string;
    /** What its heading shows: a name, with a picture or a number. */
    title: ReactNode;
    /** The DOM id prefixes of the fields inside, so a folded card can say one is needed to play. */
    fieldPrefixes: readonly string[];
    /** Buttons on the right of the header: move, remove. */
    tools?: ReactNode;
    /** Lays out the fields, e.g. the Character card's columns on a wide screen. */
    bodyClassName?: string;
    children: ReactNode;
}

interface SplitTools {
    /** The order buttons: they stay in the closed row. */
    row: ReactNode[];
    /** The Remove button: it moves to the foot of the opened card (brief 2026-12-08-story-editor, C3). */
    remove: ReactElement<{ label: string; ariaLabel?: string }> | null;
}

/** Splits a card's `<Toolbar>` into what stays in the closed row and its Remove button. */
/** The foot word (brief C3): "Remove Character", and "Remove Lore entry" for a Lore card. */
function footLabel(ariaLabel: string | undefined): string {
    const noun = (ariaLabel ?? 'Remove').replace(/^Remove /, '').replace(/ \d+$/, '');
    return `Remove ${noun === 'Lore' ? 'Lore entry' : noun}`;
}

function splitTools(tools: ReactNode): SplitTools {
    if (!isValidElement<{ children?: ReactNode }>(tools) || tools.type !== Toolbar) return { row: tools ? [tools] : [], remove: null };
    const parts = Children.toArray(tools.props.children);
    const remove = parts.find((part) => isValidElement(part) && part.type === ConfirmButton) as SplitTools['remove'] | undefined;
    return { row: parts.filter((part) => part !== remove), remove: remove ?? null };
}

/**
 * The key in the per-device fold store that records an editor card as open. Cards start folded
 * (docs/ui-audit-2026-11-13.md, H2: with every card open, the Characters tab ran to about 31
 * screens), so the store keeps the ones opened instead.
 */
export function openKey(foldKey: string): string {
    return `open:${foldKey}`;
}

/** Opens an editor card: before a jump to one of its fields, or once it has just been added. */
export function openCard(foldKey: string): void {
    setFolded(openKey(foldKey), true);
}

/** Whether an editor card is folded now, read outside React. */
export function isCardFolded(foldKey: string): boolean {
    return !isFolded(openKey(foldKey));
}

/** Opens the cards of whatever `after` holds that `before` didn't: what was just added. */
export function openAdded(prefix: string, before: readonly { id: number }[], after: readonly { id: number }[]): void {
    const had = new Set(before.map((item) => item.id));
    for (const item of after) if (!had.has(item.id)) openCard(`${prefix}:${item.id}`);
}

/**
 * A Story editor card that folds (spec: "Folding cards"): Character, Starting Bonds, Scene,
 * Lore and the Story's own Saved replies and Replace rules. It starts folded, showing its
 * header, and opens when tapped, when just added, or for a jump to one of its fields; the device
 * remembers each one opened. Folded, its fields stay in the page, hidden, so autosave and the
 * Story assistant keep working on them (`data-fold-key`, read by the editor's jump). A folded
 * card with a field needed to play says so in its header. Its title is an h2, under the page's
 * h1 (audit M12).
 */
export function FoldingCard({ foldKey, label, title, fieldPrefixes, tools, bodyClassName, children }: FoldingCardProps) {
    const bodyId = useId();
    const folded = useFoldedState(openKey(foldKey), true);
    const { needed } = useContext(FieldMarksContext);
    const needsFilling = folded && [...needed].some((domId) => fieldPrefixes.some((prefix) => domId.startsWith(prefix)));
    const { row, remove } = splitTools(tools);

    return (
        <section className="mb-4 rounded-xl bg-surface px-4.5 py-1.5 lg:px-7 lg:py-2" aria-label={label}>
            <div className="flex min-h-14 items-center gap-1">
                <div className="min-w-0 flex-1">
                    <FoldTitle foldKey={openKey(foldKey)} startsFolded controls={bodyId} as="h2" chevronFirst>
                        {title}
                    </FoldTitle>
                    {needsFilling && (
                        <span className="mb-1 ml-7 inline-block rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning">Needs filling in</span>
                    )}
                </div>
                {row.length > 0 && <div className="flex flex-none items-center gap-1 [&_.button]:min-w-11 [&_.button]:px-2.5">{row}</div>}
            </div>
            <div
                id={bodyId}
                hidden={folded}
                data-fold-key={foldKey}
                className={['mt-1.5 border-t border-line pt-4 pb-3.5 lg:py-5', bodyClassName].filter(Boolean).join(' ')}
            >
                {children}
                {remove && (
                    <div className="col-span-full mt-4 border-t border-line pt-2">
                        {cloneElement(remove, { label: footLabel(remove.props.ariaLabel) })}
                    </div>
                )}
            </div>
        </section>
    );
}

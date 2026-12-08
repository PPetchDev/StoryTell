'use client';

import { useRef } from 'react';

import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { Cast, characterColour, Portraits } from '@/lib/character-colour';
import { SCROLL_FADES, useScrollFade } from '@/lib/scroll-fade';
import { NotMetYet } from '@/components/chat/not-met-yet';

/**
 * A chip: 44px to tap with 8px between (audit M34), its edge 3:1 (H14). Nudged, it takes the accent
 * edge and tint while its name stays the text colour (H16: accent on the tint read 4.18:1). The
 * ring is drawn inside, since the row scrolls and would clip one outside.
 */
const CHIP = [
    'bare-button inline-flex min-h-11 shrink-0 items-center gap-1.5',
    'rounded-full border border-field-line bg-surface py-1',
    'text-sm font-semibold',
    'cursor-pointer press focus-ring-inset',
    'aria-pressed:border-accent aria-pressed:bg-accent-soft',
    'disabled:cursor-not-allowed disabled:text-faint',
].join(' ');

/**
 * A Character's chip, a portrait only (its name for screen readers and as a title): a 36px ring in a
 * 44px tap area like the composer's tools, the portrait in its middle, so the two rows line up.
 */
const PORTRAIT_CHIP = [
    'bare-button icon-ring inline-flex size-11 shrink-0 items-center justify-center rounded-full',
    'cursor-pointer press focus-ring-inset disabled:cursor-not-allowed',
    // The nudge ring is drawn outside the portrait, where the 36px picture left it all but hidden (docs/ui-audit-2026-11-21.md, L12).
    'aria-pressed:outline-2 aria-pressed:outline-accent aria-pressed:-outline-offset-2',
].join(' ');

interface CharacterRowProps {
    characters: readonly { id: number; name: string }[];
    /** Some Characters are left out as not met yet: one "Not met yet" stands in for them. */
    unmet?: boolean;
    cast: Cast;
    portraits: Portraits;
    /** The ids sitting out of this Chat: they get no chip. */
    sittingOut: readonly number[];
    /** The Character nudged for the next turn, or null. */
    nudge: number | null;
    /** A turn or a write is in flight. */
    disabled: boolean;
    onNudge(characterId: number | null): void;
    /** "Who's here": the sheet from the Chat menu. */
    onWhosHere(): void;
}

/**
 * The composer's second band (.scratch/speaker-controls/spec.md, "The Character row"): one chip per
 * Character not sitting out, tapped to nudge them in the next turn (one at a time, a second tap
 * takes it back), then "Who's here". Shown only with two or more Characters; it scrolls sideways
 * when it overflows, and fades at an end that hides more.
 */
export function CharacterRow({ characters, unmet = false, cast, portraits, sittingOut, nudge, disabled, onNudge, onWhosHere }: CharacterRowProps) {
    const scroller = useRef<HTMLDivElement>(null);
    const fade = useScrollFade(scroller);
    if (characters.length + (unmet ? 1 : 0) < 2) return null;
    const out = sittingOut.length;
    const nudged = nudge === null ? undefined : characters.find((character) => character.id === nudge);
    return (
        <div className="flex min-w-0 flex-col">
        <div
            ref={scroller}
            className={`flex min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${SCROLL_FADES[fade]}`}
            role="group"
            aria-label="Nudge a Character"
            data-fade={fade}
        >
            {/* A plain word beside the Nudge faces (brief 2026-12-08-chat, section 8.4): text, not a button. */}
            <span className="shrink-0 text-sm whitespace-nowrap text-muted">Speak next:</span>
            {characters
                .filter((character) => !sittingOut.includes(character.id))
                .map((character) => {
                    const pressed = nudge === character.id;
                    return (
                        <button
                            key={character.id}
                            type="button"
                            className={PORTRAIT_CHIP}
                            aria-pressed={pressed}
                            title={pressed ? `Take back the nudge on ${character.name}` : `Nudge ${character.name} to speak next`}
                            disabled={disabled}
                            onClick={() => onNudge(pressed ? null : character.id)}
                        >
                            <CharacterPortrait
                                name={character.name}
                                colour={characterColour(character.id, cast)}
                                portrait={portraits[character.id]}
                                className="size-7 rounded-full object-cover text-xs"
                            />
                            <span className="sr-only">{character.name}</span>
                        </button>
                    );
                })}
            {/* One for everyone not met yet (.scratch/hide-characters-not-met/spec.md): nothing to tap, no count. */}
            {unmet && <NotMetYet className="flex shrink-0 items-center px-1 whitespace-nowrap" />}
            <button type="button" className={`${CHIP} px-3 text-muted`} disabled={disabled} onClick={onWhosHere}>
                {out > 0 ? `${out} sitting out` : "Who's here"}
            </button>
        </div>
            {/* What the nudge does, in words, while one is set. */}
            <div role="status">
                {nudged && <p className="m-0 pt-1 text-sm text-muted">{nudged.name} is asked to speak in the next reply. Free. Tap again to undo.</p>}
            </div>
        </div>
    );
}

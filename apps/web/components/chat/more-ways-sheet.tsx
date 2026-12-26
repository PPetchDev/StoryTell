'use client';

import { ReactNode, useRef } from 'react';

import { FACE_BUTTON, NameUnderFace } from '@/components/chat/name-under-face';
import { NotMetYet } from '@/components/chat/not-met-yet';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { Sheet } from '@/components/sheet/sheet';
import { Cast, characterColour, Portraits } from '@/lib/character-colour';
import { SCROLL_FADES, useScrollFade } from '@/lib/scroll-fade';

/** One tool behind `+`: its icon, its name and what it does. */
export interface MoreWay {
    key: string;
    icon: ReactNode;
    name: string;
    /** What it does; what a tap undoes while it is set. */
    line: string;
    /** Why it can't be used now, in place of `line`; null while it can. */
    whyNot: string | null;
    /** It is set for the next message, or under way: a tap takes it back. Left out for a tool that is only used. */
    set?: boolean;
    onTap(): void;
}

/** Who can be asked to speak next (.scratch/speaker-controls/spec.md): what the composer needs of the cast. */
export interface NextSpeakers {
    characters: readonly { id: number; name: string }[];
    /** Some Characters are left out as not met yet: one "Not met yet" stands in for them. */
    unmet: boolean;
    cast: Cast;
    portraits: Portraits;
    /** The ids sitting out of this Chat: they are not asked. */
    sittingOut: readonly number[];
    /** The Character nudged for the next turn, or null. */
    nudge: number | null;
    onNudge(characterId: number | null): void;
}

const ROW = [
    'bare-button flex min-h-[58px] w-full items-center gap-3.5 rounded-md py-[5px] text-left',
    'cursor-pointer press focus-ring-inset',
    'aria-disabled:cursor-not-allowed',
].join(' ');

/**
 * "More ways to answer", behind the composer's `+`: every tool with its name and a line on what it
 * does, and who speaks next. One that can't be used now stays in its place and says why; it keeps
 * its focus stop (aria-disabled), so a screen reader hears the reason too.
 */
export function MoreWaysSheet({
    ways,
    speakers,
    speakersDisabled,
    onNudge,
    onClose,
}: {
    ways: MoreWay[];
    speakers: NextSpeakers | null;
    speakersDisabled: boolean;
    onNudge(characterId: number | null): void;
    onClose(): void;
}) {
    return (
        <Sheet label="More ways to answer" title="More ways to answer" onClose={onClose}>
            <ul className="m-0 list-none divide-y-[1.5px] divide-line border-t-[1.5px] border-line p-0" aria-label="Tools">
                {ways.map((way) => (
                    <li key={way.key} data-way={way.key}>
                        <button
                            type="button"
                            className={ROW}
                            aria-pressed={way.set}
                            aria-disabled={way.whyNot !== null}
                            onClick={() => {
                                if (way.whyNot === null) way.onTap();
                            }}
                        >
                            <span className={`grid h-10 w-[34px] shrink-0 place-items-center ${way.set ? 'ink-plate before:inset-[0_-4px_-4px]' : way.whyNot === null ? 'text-text' : 'text-faint'}`}>{way.icon}</span>
                            <span className="flex min-w-0 flex-col">
                                <span className={`text-[1.0625rem] leading-[1.3] font-semibold ${way.whyNot === null ? 'text-text' : 'text-faint'}`}>{way.name}</span>{' '}
                                <span className="text-[0.90625rem] leading-[1.35] text-muted">{way.whyNot ?? way.line}</span>
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
            {speakers && speakers.characters.length + (speakers.unmet ? 1 : 0) >= 2 && <WhoSpeaksNext speakers={speakers} disabled={speakersDisabled} onNudge={onNudge} />}
        </Sheet>
    );
}

/** The Characters' round pictures with their names: a tap asks one to speak in the next reply, a second takes it back. */
function WhoSpeaksNext({ speakers, disabled, onNudge }: { speakers: NextSpeakers; disabled: boolean; onNudge(characterId: number | null): void }) {
    const { characters, unmet, cast, portraits, sittingOut, nudge } = speakers;
    const scroller = useRef<HTMLDivElement>(null);
    const fade = useScrollFade(scroller);
    return (
        <>
            <h3 className="mt-2.5 mb-0.5 text-note font-semibold text-muted">Who speaks next</h3>
            <div
                ref={scroller}
                className={`-mx-1 flex items-start gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${SCROLL_FADES[fade]}`}
                role="group"
                aria-label="Who speaks next"
                data-fade={fade}
            >
                {characters
                    .filter((character) => !sittingOut.includes(character.id))
                    .map((character) => (
                        <button
                            key={character.id}
                            type="button"
                            className={`${FACE_BUTTON} gap-1 aria-pressed:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40`}
                            aria-pressed={nudge === character.id}
                            disabled={disabled}
                            onClick={() => onNudge(nudge === character.id ? null : character.id)}
                        >
                            <CharacterPortrait name={character.name} colour={characterColour(character.id, cast)} portrait={portraits[character.id]} ring className="size-14 rounded-full object-cover text-lg" />
                            <NameUnderFace character={character} />
                        </button>
                    ))}
                {/* One for everyone not met yet (.scratch/hide-characters-not-met/spec.md): nothing to tap, no count. */}
                {unmet && <NotMetYet className="flex min-h-14 shrink-0 items-center px-2 whitespace-nowrap" />}
            </div>
        </>
    );
}

'use client';

import { ComponentType, useId, useState } from 'react';

import { COLUMN, SHORTEST_HIDDEN } from '@/components/chat/chat-classes';
import {
    AfternoonIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    ChaptersIcon,
    CloseIcon,
    DawnIcon,
    DiceIcon,
    EveningIcon,
    FaceIcon,
    IconProps,
    MorningIcon,
    NightIcon,
    NoonIcon,
    OutfitIcon,
    PinIcon,
    PlaceIcon,
    TargetIcon,
    WeatherIcon,
} from '@/components/icons';
import { bondGateInWords } from '@/lib/bonds';
import { Chat, signedStat, TimeOfDay } from '@/lib/chat';
import { RoleStat, Scene } from '@/lib/story';

/** A row of the opened detail: Established facts, Conditions, Items, Chapters, Hide Scene strip. */
const DETAIL_ROW = 'bare-button flex min-h-11 basis-full items-center justify-between gap-2 border-t border-line px-2 text-left text-sm text-muted cursor-pointer focus-ring-inset';

interface SceneStripProps {
    /** The Chat's current Scene; null in free play. */
    current: Chat['currentScene'];
    /** The Chat's Time of day; null while the story has not made one clear. */
    timeOfDay: TimeOfDay | null;
    /** Where the story is now (CONTEXT.md, "Place"); null until the story makes it clear. */
    place?: string | null;
    /** The weather in the story now; null until the story shows it. */
    weather?: string | null;
    /** What the Characters are wearing now (CONTEXT.md, "Outfit"), for those the story has shown. */
    outfits?: Chat['outfits'];
    /** How the user and each Character are now in body or senses (.scratch/scene-state/spec.md); `characterId` null is the user. */
    conditions?: Chat['conditions'];
    /** Opens the Conditions sheet; without it, the strip has no Conditions row. */
    onOpenConditions?(): void;
    /** The Story's Scenes, which hold each one's goal; empty while the Story can't be read. */
    scenes: Scene[];
    /** The Story's Characters, to name a Scene's Bond gates; empty while the Story can't be read. */
    characters?: readonly { id: number; name: string }[];
    /** How many Established facts the Chat holds (.scratch/facts-panel/spec.md). */
    factCount?: number;
    /** Opens the Facts panel; without it, the strip has no Facts row. */
    onOpenFacts?(): void;
    /** How many Items are held now (.scratch/story-items/spec.md). */
    itemCount?: number;
    /** Opens the Items sheet; without it, the strip has no Items row. */
    onOpenItems?(): void;
    /** How many people the Chat has met (.scratch/people-met/spec.md). */
    peopleCount?: number;
    /** Opens the People met sheet; without it, the strip has no People met row. */
    onOpenPeople?(): void;
    /** How many loose ends the Chat keeps open (.scratch/open-threads/spec.md). */
    openLooseCount?: number;
    /** Opens the Loose ends sheet; without it, the strip has no Loose ends row. */
    onOpenLoose?(): void;
    /** Opens the Chapters, with Move on (.scratch/scene-chapters/spec.md); left out where the Story has no Scenes. */
    onOpenChapters?(): void;
    /** The Role's Stats (CONTEXT.md, "Stat"), shown once opened; empty without. */
    stats?: readonly RoleStat[];
    onHide(): void;
}

const TIME_OF_DAY: Record<TimeOfDay, { Icon: ComponentType<IconProps>; label: string }> = {
    dawn: { Icon: DawnIcon, label: 'Dawn' },
    morning: { Icon: MorningIcon, label: 'Morning' },
    noon: { Icon: NoonIcon, label: 'Noon' },
    afternoon: { Icon: AfternoonIcon, label: 'Afternoon' },
    evening: { Icon: EveningIcon, label: 'Evening' },
    night: { Icon: NightIcon, label: 'Night' },
};

/** A small icon before a word in the strip, on its first line. */
const STRIP_ICON = 'mr-1 inline-block shrink-0 align-[-0.2em]';

/**
 * A thin strip under the top bar (spec: "Scene strip"): the current Scene's name, the Time of day
 * once there is one (spec: "Story clock"), the Place once the story has one (.scratch/info-box/spec.md),
 * and the Scene's goal (its situation), or "Free play", then what its Bond gates wait for. Opened,
 * it also shows the Weather and what each Character is wearing.
 * The Chat re-reads until each turn's background calls settle, so a Scene or time the judge moved
 * on to shows then. A tap opens it to read the goal whole and closes it again; its own ✕ hides it,
 * and ⋯ brings it back (audit M30: a tap used to hide it, with the goal cut off and no way to read it).
 * Opened, its last rows open the Chat's Established facts (.scratch/facts-panel/spec.md), its
 * Items (.scratch/story-items/spec.md), its People met (.scratch/people-met/spec.md) and its
 * Loose ends (.scratch/open-threads/spec.md).
 */
export function SceneStrip({
    current,
    timeOfDay,
    place = null,
    weather = null,
    outfits = [],
    conditions = [],
    onOpenConditions,
    scenes,
    characters = [],
    factCount = 0,
    onOpenFacts,
    itemCount = 0,
    onOpenItems,
    peopleCount = 0,
    onOpenPeople,
    openLooseCount = 0,
    onOpenLoose,
    onOpenChapters,
    stats = [],
    onHide,
}: SceneStripProps) {
    const [open, setOpen] = useState(false);
    const hideNoteId = useId();
    const scene = current ? scenes.find((candidate) => candidate.id === current.id) : undefined;
    const goal = scene?.situation ?? '';
    // Its Bond gates in plain words (.scratch/bond-axes/spec.md): what the Scene waits for, toward "you".
    const nameOf = (characterId: number | null) =>
        characterId === null ? 'you' : (characters.find((character) => character.id === characterId)?.name ?? 'someone');
    const waiting = (scene?.gates ?? []).map((gate) => bondGateInWords(nameOf(gate.fromCharacterId), nameOf(gate.toCharacterId), gate.axis, gate.atLeast));
    const time = timeOfDay ? TIME_OF_DAY[timeOfDay] : null;
    // Only the Characters the Story still has, under their names.
    const wearing = outfits.flatMap((entry) => {
        const name = characters.find((character) => character.id === entry.characterId)?.name;
        return name ? [{ ...entry, name }] : [];
    });
    // The user's as "You", then the Characters the Story still has, under their names.
    const how = (conditions ?? []).flatMap((entry) => {
        const name = entry.characterId === null ? 'You' : characters.find((character) => character.id === entry.characterId)?.name;
        return name ? [{ ...entry, name }] : [];
    });
    return (
        // To the screen edges on a phone, like the top bar (docs/ui-audit-2026-11-21.md, M3); half-way into the padding on a wide screen.
        <div className={`-mx-2 flex shrink-0 max-lg:-mx-4 max-lg:px-2 flex-wrap items-start border-b border-line bg-surface ${COLUMN} ${SHORTEST_HIDDEN}`}>
            <button
                type="button"
                className="bare-button flex min-h-11 min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-left text-sm text-muted cursor-pointer focus-ring-inset"
                aria-expanded={open}
                onClick={() => setOpen((was) => !was)}
            >
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                {/*
                  * Closed, beside a Place: the name, the Time and the Place are one line of their own, and where they
                  * don't all fit the name and the Place give way together, each by its own length. The Place used to get
                  * only what the name left it, 86px of its 169 (docs/ui-audit-2026-11-16.md L9), though it is what changes
                  * as the story moves. Otherwise this wrapper is not there for layout at all.
                  */}
                <span className={!open && place ? 'flex min-w-0 flex-[1_0_100%] items-center gap-x-2.5' : 'contents'} data-strip-line>
                {/* The name gives way by its own length, never capped at half the strip: at 360 that left about nine characters and set the pin above the cut name (docs/ui-audit-2026-11-21.md, L5). */}
                <span className={`font-semibold text-text ${open ? 'shrink-0' : 'min-w-0 shrink truncate'}`}>
                    <span className="sr-only">Scene: </span>
                    <PinIcon size={14} className={STRIP_ICON} />
                    {current ? current.name : 'Free play'}
                </span>
                {time && (
                    // Short, so it never gives way to the goal.
                    <span className="shrink-0 text-text">
                        <span className="sr-only">Time: </span>
                        <time.Icon size={14} className={STRIP_ICON} />
                        {time.label}
                    </span>
                )}
                {place && (
                    // Where the story is: one line while closed, whole once opened.
                    <span className={`min-w-0 text-text [overflow-wrap:anywhere] ${open ? '' : 'shrink truncate'}`}>
                        <span className="sr-only">Place: </span>
                        <PlaceIcon size={14} className={STRIP_ICON} />
                        {place}
                    </span>
                )}
                </span>
                {open && weather && (
                    <span className="min-w-0 text-text [overflow-wrap:anywhere]">
                        <span className="sr-only">Weather: </span>
                        <WeatherIcon size={14} className={STRIP_ICON} />
                        {weather}
                    </span>
                )}
                {goal !== '' && (
                    // Two lines at most while closed; whole once opened. Beside a Place it takes a row of its own, one line while closed,
                    // so the two never squeeze each other into a sliver.
                    // On a phone the closed strip is one line, and the goal waits in the opened detail (brief 2026-12-08-chat, S1, S2, Q2);
                    // opened, it always takes a row of its own, so it is never squeezed beside the name.
                    <span className={`min-w-0 [overflow-wrap:anywhere] ${place || open ? 'flex-[1_0_100%]' : 'flex-1'} ${open ? '' : `max-lg:hidden ${place ? 'line-clamp-1' : 'line-clamp-2'}`}`}>
                        <span className="sr-only">Goal: </span>
                        <TargetIcon size={14} className={STRIP_ICON} />
                        {goal}
                    </span>
                )}
                {/* What the Scene's Bond gates wait for (.scratch/bond-axes/spec.md): a line of its own, wrapping, never cut off. */}
                {waiting.length > 0 && <span className={`min-w-0 flex-[1_0_100%] [overflow-wrap:anywhere] ${open ? '' : 'max-lg:hidden'}`}>Waiting for: {waiting.join('; ')}</span>}
                {/* What each Character is wearing now (.scratch/info-box/spec.md), once opened: a line each. */}
                {open &&
                    wearing.map((entry) => (
                        <span key={entry.characterId} className="min-w-0 flex-[1_0_100%] [overflow-wrap:anywhere]" data-outfit>
                            <OutfitIcon size={14} className={STRIP_ICON} />
                            <span className="font-semibold text-text">{entry.name}</span> <span className="sr-only">is wearing </span>
                            {entry.outfit}
                        </span>
                    ))}
                {/* How each is now in body or senses (.scratch/scene-state/spec.md), once opened: a line each. */}
                {open &&
                    how.map((entry) => (
                        <span key={entry.characterId ?? 'you'} className="min-w-0 flex-[1_0_100%] [overflow-wrap:anywhere]" data-condition>
                            <FaceIcon size={14} className={STRIP_ICON} />
                            <span className="font-semibold text-text">{entry.name}</span> <span className="sr-only">{entry.characterId === null ? 'are' : 'is'} </span>
                            {entry.condition}
                        </span>
                    ))}
                {/* What the user's part is good at (.scratch/judge-rolls/spec.md), once opened: one line, wrapping. */}
                {open && stats.length > 0 && (
                    <span className="min-w-0 flex-[1_0_100%] [overflow-wrap:anywhere]" data-stats>
                        <DiceIcon size={14} className={STRIP_ICON} />
                        <span className="font-semibold text-text">Your Stats</span>{' '}
                        {stats.map((stat) => `${stat.name} ${signedStat(stat.value)}`).join(' · ')}
                    </span>
                )}
                </span>
                {/* The whole row opens the detail; the chevron says so. */}
                <ChevronDownIcon size={18} className={`mt-0.5 shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
            </button>
            {/* From 1024px, Chapters keeps a word button on the strip (S5); on a phone it is a row of the opened detail. */}
            {onOpenChapters && (
                <button
                    type="button"
                    className="bare-button hidden min-h-11 shrink-0 cursor-pointer items-center gap-1.5 px-3 text-sm font-semibold text-text press focus-ring-inset lg:inline-flex"
                    title="Chapters: each Scene so far, and Move on"
                    aria-haspopup="dialog"
                    onClick={onOpenChapters}
                >
                    <ChaptersIcon size={18} className="text-muted" />
                    Chapters
                </button>
            )}
            {/*
              * The owner looked for the X and found no way to close the strip (2026-12-08, overriding brief S4): it is back at the
              * end of the strip on every size, closed or opened, beside the opened detail's Hide Scene strip row. Named apart from
              * that row, so each name is one control's, and with no "Chat menu" in it beside the real one.
              */}
            <button
                type="button"
                className="bare-button grid size-11 shrink-0 cursor-pointer place-items-center text-muted press focus-ring-inset"
                aria-label="Hide the Scene strip"
                title="Hide the Scene strip (the Chat menu brings it back)"
                onClick={onHide}
                data-hide-strip-x
            >
                <CloseIcon size={18} />
            </button>
            {/* Opened, a row of its own under the rest: the Chat's Established facts, in a sheet (.scratch/facts-panel/spec.md). */}
            {open && onOpenFacts && (
                <button
                    type="button"
                    className={DETAIL_ROW}
                    aria-haspopup="dialog"
                    onClick={onOpenFacts}
                    data-open-facts
                >
                    <span>
                        <span className="font-semibold text-text">Established facts</span> · {factCount === 0 ? 'none yet' : factCount}
                    </span>
                    <ChevronRightIcon size={16} className="shrink-0" />
                </button>
            )}
            {/* And how each is now, in a sheet to fix them (.scratch/scene-state/spec.md). */}
            {open && onOpenConditions && (
                <button
                    type="button"
                    className={DETAIL_ROW}
                    aria-haspopup="dialog"
                    onClick={onOpenConditions}
                    data-open-conditions
                >
                    <span>
                        <span className="font-semibold text-text">Conditions</span> · {how.length === 0 ? 'none' : how.length}
                    </span>
                    <ChevronRightIcon size={16} className="shrink-0" />
                </button>
            )}
            {/* And the Chat's Items, who holds what, in a sheet of their own (.scratch/story-items/spec.md). */}
            {open && onOpenItems && (
                <button
                    type="button"
                    className={DETAIL_ROW}
                    aria-haspopup="dialog"
                    onClick={onOpenItems}
                    data-open-items
                >
                    <span>
                        <span className="font-semibold text-text">Items</span> · {itemCount === 0 ? 'none yet' : itemCount}
                    </span>
                    <ChevronRightIcon size={16} className="shrink-0" />
                </button>
            )}
            {/* And the Chat's People met, the named people the story made up, under the Items (.scratch/people-met/spec.md). */}
            {open && onOpenPeople && (
                <button
                    type="button"
                    className={DETAIL_ROW}
                    aria-haspopup="dialog"
                    onClick={onOpenPeople}
                    data-open-people
                >
                    <span>
                        <span className="font-semibold text-text">People met</span> · {peopleCount === 0 ? 'none yet' : peopleCount}
                    </span>
                    <ChevronRightIcon size={16} className="shrink-0" />
                </button>
            )}
            {/* And the Chat's Loose ends, its promises, plans and unanswered questions, under the People met (.scratch/open-threads/spec.md). */}
            {open && onOpenLoose && (
                <button
                    type="button"
                    className={DETAIL_ROW}
                    aria-haspopup="dialog"
                    onClick={onOpenLoose}
                    data-open-loose
                >
                    <span>
                        <span className="font-semibold text-text">Loose ends</span> · {openLooseCount === 0 ? 'none yet' : `${openLooseCount} open`}
                    </span>
                    <ChevronRightIcon size={16} className="shrink-0" />
                </button>
            )}
            {/* The Chapters, as a row on a phone (S3): the same sheet as the menu's. */}
            {open && onOpenChapters && (
                <button type="button" className={`${DETAIL_ROW} lg:hidden`} aria-haspopup="dialog" onClick={onOpenChapters} data-open-chapters>
                    <span className="flex min-w-0 flex-col py-1">
                        <span className="font-semibold text-text">Chapters</span>
                        <span>Each Scene so far, and Move on</span>
                    </span>
                    <ChevronRightIcon size={16} className="shrink-0" />
                </button>
            )}
            {/* Its way to close in words too (S3), beside the X; the Chat menu's "Show Scene strip" brings it back. */}
            {open && (
                // Named by its own words only: the sub-line describes it, so its name never holds "Chat menu" beside the real one.
                <button type="button" className={DETAIL_ROW} aria-label="Hide Scene strip" aria-describedby={hideNoteId} onClick={onHide} data-hide-strip>
                    <span className="flex min-w-0 flex-col py-1">
                        <span className="font-semibold text-text">Hide Scene strip</span>
                        <span id={hideNoteId}>The Chat menu brings it back.</span>
                    </span>
                    {/* A row like Chapters, with its arrow, so it reads as something to tap (review, S3). */}
                    <ChevronRightIcon size={16} className="shrink-0" />
                </button>
            )}
        </div>
    );
}

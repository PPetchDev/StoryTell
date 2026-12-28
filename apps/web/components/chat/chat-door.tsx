'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';

import { AuthorsNoteForm, IdentitySwap, noteSummary, RenameForm, sittingOutSummary, WhosInForm } from '@/components/chat/door-forms';
import { DoorDownload, DoorLink, DoorRow, DoorSwitch, GROUP_LABEL, ROWS } from '@/components/chat/door-rows';
import { NotebookForm, notebookSummary } from '@/components/chat/notebook-form';
import { FACE_BUTTON, NameUnderFace } from '@/components/chat/name-under-face';
import { NotMetYet } from '@/components/chat/not-met-yet';
import { ReachOutForm } from '@/components/chat/reach-out-form';
import { ChevronDownIcon, MapIcon, OutfitIcon, PageIcon, PictureIcon, SearchIcon, SignpostIcon, SlidersIcon, TargetIcon } from '@/components/icons';
import { PictureCreditBand } from '@/components/low-credit';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { KEEP_LAYER, Sheet } from '@/components/sheet/sheet';
import { Autosave } from '@/components/story-editor/autosave';
import { TextSizeSetting } from '@/components/text-size-setting';
import { ThreadPicturesSetting, ThreadTextSetting } from '@/components/thread-look-setting';
import { bondGateInWords } from '@/lib/bonds';
import { bookHref } from '@/lib/book';
import { Cast, characterColour, Portraits } from '@/lib/character-colour';
import { Chat, messageHref, signedStat } from '@/lib/chat';
import { counted, HAPPENED_LINE, nothingYet, RecordRow, recordRows, STEER_LINE, steerLine, THIS_CHAT_LINE, whereLine } from '@/lib/door';
import { DoorPage, DoorTrail } from '@/lib/door-trail';
import { reachOutApi, ReachOutHours, reachOutSummary } from '@/lib/reach-out';
import { SCROLL_FADES, useScrollFade } from '@/lib/scroll-fade';
import { RoleStat, Scene } from '@/lib/story';

/** What the door shows of the Chat, and what its rows do. Each opens what it always opened: only the way to it is new. */
export interface ChatDoorProps {
    chat: Chat;
    /** The Story's Character ids in cast order, which pick each Character's colour. */
    cast: Cast;
    /** The whole cast's names, for the Scene's Bond gates, the Outfits and the Conditions. */
    everyone: readonly { id: number; name: string }[];
    /** The Story's Characters in cast order; only those met in a Chat that hides the unmet. */
    characters: readonly { id: number; name: string }[];
    /** Some Characters are left out as not met yet (.scratch/hide-characters-not-met/spec.md). */
    unmet?: boolean;
    portraits: Portraits;
    /** The Story's Scenes; empty without, or while the Story can't be read. */
    scenes: Scene[];
    /** The Role's Stats (CONTEXT.md, "Stat"); empty without. */
    stats: readonly RoleStat[];
    /** The last write's error, shown in "Who's in this Chat" while it is open. */
    error: string | null;
    /** A turn or a write is in flight, or a Message is being edited. */
    busy: boolean;
    /** Why, where that lasts longer than a moment. */
    busyWhy: string | null;
    /** The Chat's Snapshots and Bookmarks; null until they are loaded. */
    snapshotCount: number | null;
    bookmarkCount: number | null;
    onOpenProfile(characterId: number): void;
    onOpenFind(): void;
    onOpenRecap(): void;
    /** The Chapters, with Move on (.scratch/scene-chapters/spec.md); left out where the Story has no Scenes. */
    onOpenChapters?(): void;
    /** A record's own sheet: Loose ends, People met, Items, Established facts, Conditions. */
    onOpenRecord(record: RecordRow['key']): void;
    onOpenMemory(): void;
    /** Lore from this Chat (.scratch/lore-from-chat/spec.md); left out while there is only the Opening. */
    onOpenLoreSuggestions?(): void;
    cue: string | null;
    onOpenCue(): void;
    /** Why no Cue can be set now, as the composer's + says it; null while one can. */
    cueWhyNot: string | null;
    onWatch(): void;
    /** Why Watch can't start now; null while it can. */
    watchWhyNot: string | null;
    /** Asks first, then has the Epilogue written (.scratch/endings/spec.md). */
    onEndStory(): void;
    endWhyNot: string | null;
    onSwapIdentity(personaId: number | null): void;
    onRename(title: string): void;
    /** Saves the Author's note; an empty text clears it. */
    onSetAuthorsNote(text: string): void;
    /** Saves who is sitting out, the whole set at once. */
    onSetSittingOut(characterIds: number[]): void;
    onSetAutoRead(on: boolean): void;
    onSetEndingSuggestions(on: boolean): void;
    onSetAutoDiary(on: boolean): void;
    onSetDressStage(on: boolean): void;
    onSetCharacterThoughts(on: boolean): void;
    onSetCheckReplies(on: boolean): void;
    onSetCharactersLive(on: boolean): void;
    /** Hides the Characters not met yet ("Show the whole cast" is its opposite). */
    onSetHideUnmet(on: boolean): void;
    onShowTour(): void;
    /** Archives the Chat (.scratch/archive-a-chat/spec.md): one tap, no question; the band on the screen brings it back. */
    onArchive(): void;
    /** Asks first, then clears the Chat. */
    onReset(): void;
    novel: boolean;
    onSetNovel(on: boolean): void;
}

/** The Player's notebook, which saves itself past the sheet's end: the bar keeps its words and its autosave. */
export interface NotebookState {
    text: string;
    autosave: Autosave;
    onChange(text: string): void;
}

interface Props extends ChatDoorProps {
    trail: DoorTrail;
    notebook: NotebookState;
    /** Leaves the Chat for another page. */
    onLeave(href: string): void;
}

const PAGE_NAME: Record<DoorPage, string> = {
    door: 'About this Chat',
    happened: 'What has happened',
    steer: 'Steer the story',
    chat: 'This Chat',
    runs: 'What runs by itself',
    rename: 'Rename Chat',
    note: "Author's note",
    notebook: 'Notebook',
    who: "Who's in this Chat",
    reach: 'Characters message first',
};

/** On a page, a tap on `x` that opens something over the Chat: the door closes first, so what opens takes the focus. */
type Choose = (action: () => void) => () => void;

/**
 * "About this Chat" (brief 2026-12-24-app-rework-step-2-door): the one door to everything that is
 * not the story. The Characters met, six rows, and how the story is shown; three of the rows open
 * a page of their own in the same sheet. A sheet from the bottom on a phone, a panel at the right
 * from 1024px.
 */
export function ChatDoor(props: Props) {
    const { trail, chat } = props;
    const page = trail.trail[trail.trail.length - 1] ?? 'door';
    const content = useRef<HTMLDivElement>(null);
    const [moved, setMoved] = useState(false);

    // On a page: focus on its Back, unless its form took it. Back from one: on the row it came from.
    const before = useRef(trail.trail);
    /** How tall the sheet was on the page before. */
    const height = useRef(0);
    useEffect(() => {
        const was = before.current;
        const now = trail.trail;
        before.current = now;
        const sheet = content.current?.closest<HTMLElement>('[role="dialog"]');
        if (!sheet) return;
        const tall = height.current;
        height.current = sheet.offsetHeight;
        if (was === now) return;
        setMoved(true);
        if (now.length > was.length) {
            // As tall as the page before it, so the head never jumps under the finger.
            sheet.style.minHeight = `min(${tall}px, 92dvh)`;
            height.current = sheet.offsetHeight;
            sheet.scrollTop = 0;
            const taken = document.activeElement?.matches('input, textarea') && sheet.contains(document.activeElement);
            if (!taken) sheet.querySelector<HTMLElement>('[data-sheet-back]')?.focus();
        } else if (now.length > 0) {
            if (now.length === 1) sheet.style.minHeight = '';
            height.current = sheet.offsetHeight;
            sheet.querySelector<HTMLElement>(`[data-door-row="${was[now.length]}"]`)?.focus();
        }
    }, [trail.trail]);

    const choose: Choose = (action) => () => {
        trail.close();
        action();
    };

    return (
        <Sheet label={PAGE_NAME[page]} title={PAGE_NAME[page]} onClose={() => trail.close()} onBack={page === 'door' ? undefined : trail.back}>
            <div ref={content} key={page} className={moved ? `${KEEP_LAYER} motion-safe:animate-page-in` : ''} data-door-page={page}>
                {page === 'door' && <DoorItself {...props} choose={choose} />}
                {page === 'happened' && <Happened {...props} choose={choose} />}
                {page === 'steer' && <Steer {...props} choose={choose} />}
                {page === 'chat' && <ThisChat {...props} choose={choose} />}
                {page === 'runs' && <Runs {...props} />}
                {page === 'reach' && <ReachOut {...props} />}
                {page === 'rename' && (
                    <RenameForm
                        title={chat.title}
                        onSave={(title) => {
                            trail.close();
                            props.onRename(title);
                        }}
                    />
                )}
                {page === 'note' && (
                    <AuthorsNoteForm
                        note={chat.authorsNote}
                        onSave={(text) => {
                            trail.close();
                            props.onSetAuthorsNote(text);
                        }}
                        onCancel={() => trail.close()}
                    />
                )}
                {page === 'notebook' && <NotebookForm value={props.notebook.text} autosave={props.notebook.autosave} onChange={props.notebook.onChange} />}
                {page === 'who' && (
                    <WhosInForm
                        chat={chat}
                        cast={props.cast}
                        characters={props.characters}
                        unmet={props.unmet ?? false}
                        portraits={props.portraits}
                        busy={props.busy}
                        error={props.error}
                        onSave={props.onSetSittingOut}
                    />
                )}
            </div>
        </Sheet>
    );
}

type PageProps = Props & { choose: Choose };

/** The door's own screen: whole at 390 by 844, with no scrolling. */
function DoorItself(props: PageProps) {
    const { chat, cue, snapshotCount, bookmarkCount, trail, choose } = props;
    return (
        <>
            <Faces {...props} />
            <ul className={ROWS}>
                <DoorLink id="where" icon={<MapIcon size={22} />} label="Where you are" line={whereLine(chat)} list href={`/stories/${chat.storyId}/map?chat=${chat.id}`} onLeave={props.onLeave} />
                <DoorRow id="happened" icon={<PageIcon size={22} />} label="What has happened" line={HAPPENED_LINE} list onTap={() => trail.push('happened')} />
                <DoorLink
                    id="pictures"
                    icon={<PictureIcon size={22} />}
                    label="Pictures"
                    line={snapshotCount ? counted(snapshotCount, 'Snapshot') : 'Snapshots of this Chat'}
                    href={`/stories/${chat.storyId}/gallery?chat=${chat.id}`}
                    onLeave={props.onLeave}
                />
                <DoorRow id="steer" icon={<SignpostIcon size={22} />} label="Steer the story" line={steerLine(chat, cue)} list={steerLine(chat, cue) === STEER_LINE} onTap={() => trail.push('steer')} />
                <DoorRow
                    id="find"
                    icon={<SearchIcon size={22} />}
                    label="Find in this Chat"
                    line={bookmarkCount ? counted(bookmarkCount, 'Bookmark') : 'Search, and your Bookmarks'}
                    onTap={choose(props.onOpenFind)}
                />
                <DoorRow id="chat" icon={<SlidersIcon size={22} />} label="This Chat" line={THIS_CHAT_LINE} list onTap={() => trail.push('chat')} />
            </ul>
            <ShownAs novel={props.novel} onPick={(novel) => choose(() => props.onSetNovel(novel))()} />
        </>
    );
}

/** The Characters met, in a row that scrolls inside itself: a round picture, the name, and the word of their Bond toward the user. */
function Faces({ chat, cast, characters, portraits, onOpenProfile, choose }: PageProps) {
    const scroller = useRef<HTMLDivElement>(null);
    const fade = useScrollFade(scroller);
    if (characters.length === 0) return <NotMetYet as="p" className="m-0 px-2 py-3" words="No Characters met yet" />;
    return (
        <div
            ref={scroller}
            className={`-mx-1 mb-1 flex items-start gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${SCROLL_FADES[fade]}`}
            role="group"
            aria-label="Characters"
            data-fade={fade}
            data-door-faces
        >
            {characters.map((character) => {
                const bond = chat.bonds.find((candidate) => candidate.fromCharacterId === character.id && candidate.toCharacterId === null)?.label ?? '';
                return (
                    <button
                        key={character.id}
                        type="button"
                        className={`${FACE_BUTTON} active:bg-surface-raised`}
                        onClick={choose(() => onOpenProfile(character.id))}
                    >
                        <CharacterPortrait name={character.name} colour={characterColour(character.id, cast)} portrait={portraits[character.id]} ring className="mb-1 size-14 rounded-full object-cover text-lg" />
                        <NameUnderFace character={character} />{' '}
                        {bond !== '' && (
                            <span className="w-0 min-w-full truncate text-center text-sm text-muted" title={bond}>
                                {bond}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

/** How the story is shown: as text (Novel or Bubbles, as Chat text is set), or as the Visual novel view. Either keeps the place in the story. */
function ShownAs({ novel, onPick }: { novel: boolean; onPick(novel: boolean): void }) {
    return (
        <div className="mx-[5px] mt-5 mb-2 grid grid-cols-2 gap-1 pen-frame" role="group" aria-label="How the story is shown">
            {(
                [
                    ['Text', false],
                    ['Visual novel', true],
                ] as const
            ).map(([label, value]) => (
                <button
                    key={label}
                    type="button"
                    className={`bare-button min-h-12 cursor-pointer rounded-md px-3 text-center font-semibold press focus-ring-inset ${novel === value ? 'ink-plate text-accent-text' : 'text-muted'}`}
                    aria-pressed={novel === value}
                    onClick={() => novel !== value && onPick(value)}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}

/** A piece of "Now": its icon, and words that wrap. */
const NowLine = ({ icon, children, ...rest }: { icon?: ReactNode; children: ReactNode; 'data-outfit'?: boolean }) => (
    <p className="m-0 flex gap-2 text-sm text-muted" {...rest}>
        {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
        <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
);

/** The Scene the Chat is in, its goal and what it waits for, whole; and what each Character is wearing. */
function Now({ chat, scenes, everyone }: PageProps) {
    const nameOf = (characterId: number | null) => (characterId === null ? 'you' : (everyone.find((character) => character.id === characterId)?.name ?? 'someone'));
    const scene = scenes.find((candidate) => candidate.id === chat.currentScene?.id);
    const goal = scene?.situation ?? '';
    // Its Bond gates in plain words (.scratch/bond-axes/spec.md), toward "you".
    const waiting = (scene?.gates ?? []).map((gate) => bondGateInWords(nameOf(gate.fromCharacterId), nameOf(gate.toCharacterId), gate.axis, gate.atLeast));
    // Only the Characters the Story still has.
    const wearing = chat.outfits.filter((entry) => everyone.some((character) => character.id === entry.characterId));
    const staged = scenes.length > 0 || chat.currentScene !== null;
    if (!staged && wearing.length === 0) return null;
    return (
        <section aria-labelledby="door-now" className="grid gap-1.5 border-b border-line px-2 pb-3" data-door-now>
            <h3 id="door-now" className="m-0 text-sm font-semibold text-muted">
                Now
            </h3>
            {staged && (
                <p className="m-0 font-semibold [overflow-wrap:anywhere]">
                    <span className="sr-only">Scene: </span>
                    {chat.currentScene?.name ?? 'Free play'}
                </p>
            )}
            {goal !== '' && (
                <NowLine icon={<TargetIcon size={16} />}>
                    <span className="sr-only">Goal: </span>
                    {goal}
                </NowLine>
            )}
            {waiting.length > 0 && <NowLine>Waiting for: {waiting.join('; ')}</NowLine>}
            {wearing.map((entry) => (
                <NowLine key={entry.characterId} icon={<OutfitIcon size={16} />} data-outfit>
                    <span className="font-semibold text-text">{nameOf(entry.characterId)}</span> <span className="sr-only">is wearing </span>
                    {entry.outfit}
                </NowLine>
            ))}
        </section>
    );
}

function Happened(props: PageProps) {
    const { chat, everyone, choose, onOpenChapters, onOpenLoreSuggestions, onOpenRecord } = props;
    const [unfolded, setUnfolded] = useState(false);
    const rows = recordRows(chat, (characterId) => everyone.find((character) => character.id === characterId)?.name ?? null);
    const empty = rows.filter((row) => row.empty);
    const record = (key: RecordRow['key']) => {
        const row = rows.find((candidate) => candidate.key === key);
        return row && !row.empty && <DoorRow id={key} label={row.label} line={row.line} onTap={choose(() => onOpenRecord(key))} />;
    };
    return (
        <>
            <Now {...props} />
            <ul className={ROWS}>
                <DoorRow id="recap" label="Previously on…" line="Where the story stands" onTap={choose(props.onOpenRecap)} />
                {onOpenChapters && <DoorRow id="chapters" label="Chapters" line="Each Scene so far, and Move on" onTap={choose(onOpenChapters)} />}
                {record('loose')}
                {record('people')}
                <DoorLink id="feel" label="How they feel" line="What changed between you, and when" href={`/stories/${chat.storyId}/chats/${chat.id}/dashboard`} onLeave={props.onLeave} />
                {record('items')}
                {record('facts')}
                {record('conditions')}
                <DoorRow id="memory" label="Memory" line="What each Character remembers" onTap={choose(props.onOpenMemory)} />
                {onOpenLoreSuggestions && <DoorRow id="lore" label="Lore from this Chat" line="New world details for the Story's Lore" onTap={choose(onOpenLoreSuggestions)} />}
                {empty.length > 0 && (
                    <li>
                        <button
                            type="button"
                            className="bare-button flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-left text-muted press focus-ring-inset active:bg-surface-raised"
                            aria-expanded={unfolded}
                            onClick={() => setUnfolded(!unfolded)}
                            data-door-empty
                        >
                            <span className="min-w-0 flex-1">{nothingYet(empty)}</span>
                            <ChevronDownIcon size={18} className={`shrink-0 motion-safe:transition-transform ${unfolded ? 'rotate-180' : ''}`} />
                        </button>
                    </li>
                )}
                {/* Each still opens its sheet: the first one can be added there by hand. */}
                {unfolded && empty.map((row) => <DoorRow key={row.key} id={row.key} label={row.label} line="None yet. Add the first" onTap={choose(() => onOpenRecord(row.key))} />)}
            </ul>
        </>
    );
}

function Steer({ chat, characters, cue, busy, busyWhy, choose, trail, onOpenChapters, ...props }: PageProps) {
    const sittingOut = sittingOutSummary(chat.sittingOut.flatMap((id) => characters.find((character) => character.id === id)?.name ?? []));
    return (
        <>
            {/* Watch and the Epilogue are seen in the story, so it does not say the story never shows them (brief part 4). */}
            <p className="m-0 px-2 pb-2 text-sm text-muted">These change what comes next.</p>
            <ul className={ROWS}>
                <DoorRow id="cue" label="Cue the Narrator" line={cue ? `Set: ${cue}` : 'A few words for the next reply only'} off={props.cueWhyNot !== null} whyOff={props.cueWhyNot} onTap={choose(props.onOpenCue)} />
                <DoorRow id="note" label="Author's note" line={noteSummary(chat.authorsNote)} off={busy} whyOff={busyWhy} onTap={() => trail.push('note')} />
                <DoorRow id="who" label="Who's in this Chat" line={sittingOut} onTap={() => trail.push('who')} />
                {onOpenChapters && <DoorRow id="move" label="Move on" line="End this Scene and go to another" onTap={choose(onOpenChapters)} />}
                <DoorRow id="watch" label="Watch the story" line="The Characters play on while you watch" off={props.watchWhyNot !== null} whyOff={props.watchWhyNot} onTap={choose(props.onWatch)} />
                <DoorRow id="end" label="End the story" line="The Narrator writes an epilogue from here" off={props.endWhyNot !== null} whyOff={props.endWhyNot} onTap={choose(props.onEndStory)} />
            </ul>
        </>
    );
}

function ThisChat({ chat, stats, busy, busyWhy, choose, trail, notebook, onLeave, onOpenChapters, ...props }: PageProps) {
    return (
        <>
            <h3 className={`${GROUP_LABEL} mt-0`}>Reading</h3>
            <ul className={ROWS}>
                <li>
                    <TextSizeSetting inChat />
                </li>
                <li>
                    <ThreadTextSetting inChat />
                </li>
                <li>
                    <ThreadPicturesSetting inChat />
                </li>
                <DoorSwitch id="read" label="Read replies aloud" line="New replies play by themselves" on={chat.autoRead} off={busy} whyOff={busyWhy} onChange={props.onSetAutoRead} />
                <li className="border-t-0 empty:hidden">
                    <PictureCreditBand usedUpToo className="mb-3" />
                </li>
            </ul>
            <h3 className={GROUP_LABEL}>You</h3>
            <ul className={ROWS}>
                <li>
                    <IdentitySwap chat={chat} disabled={busy} onSwap={props.onSwapIdentity} />
                    {/* What the user's part is good at (.scratch/judge-rolls/spec.md). */}
                    {stats.length > 0 && (
                        <p className="m-0 px-2 pb-2.5 text-sm text-muted [overflow-wrap:anywhere]" data-stats>
                            <span className="font-semibold text-text">Your Stats</span> {stats.map((stat) => `${stat.name} ${signedStat(stat.value)}`).join(' · ')}
                        </p>
                    )}
                </li>
                {/* .scratch/players-notebook/spec.md: private notes no prompt reads; the line says whether there are some. */}
                <DoorRow id="notebook" label="Notebook" line={notebookSummary(notebook.text)} onTap={() => trail.push('notebook')} />
            </ul>
            <h3 className={GROUP_LABEL}>The Chat</h3>
            <ul className={ROWS}>
                <DoorRow id="rename" label="Rename" line={chat.title} off={busy} whyOff={busyWhy} onTap={() => trail.push('rename')} />
                <DoorRow id="runs" label="What runs by itself" line="Diaries, thoughts, checks and more" onTap={() => trail.push('runs')} />
                <li>
                    <p id="door-copy" className="m-0 px-2 pt-2.5 font-semibold">
                        Keep a copy
                    </p>
                    <ul className="m-0 list-none p-0 pl-3" aria-labelledby="door-copy">
                        {/* The Book (.scratch/chat-novel/spec.md) is made of the Chapters, so it shows where they do. */}
                        {onOpenChapters && <DoorLink id="book" label="Book" line="Your Chat as a novel, a chapter per Scene" href={bookHref(chat.storyId, chat.id)} onLeave={onLeave} />}
                        <DoorDownload id="download" label="Download as text" line="The whole Chat as a .txt file" href={`/api/stories/${chat.storyId}/chats/${chat.id}/transcript`} />
                    </ul>
                </li>
                {chat.branchedFrom && (
                    // A Branch leads back to where the two Chats part (.scratch/branch/spec.md).
                    <DoorLink
                        id="branched"
                        label={`Branched from ${chat.branchedFrom.title}`}
                        line="Back to where the two Chats part"
                        href={
                            chat.branchedFrom.messageId === null
                                ? `/stories/${chat.storyId}/chats/${chat.branchedFrom.chatId}`
                                : messageHref(chat.storyId, chat.branchedFrom.chatId, chat.branchedFrom.messageId)
                        }
                        onLeave={onLeave}
                    />
                )}
                <DoorRow id="tour" label="Show the Chat tour" line="A short tour of the buttons" onTap={choose(props.onShowTour)} />
            </ul>
            <ul className={`${ROWS} mt-4`}>
                {!chat.archivedAt && <DoorRow id="archive" ends label="Archive" line="Out of the Chat list, everything kept" off={busy} whyOff={busyWhy} onTap={choose(props.onArchive)} />}
                <DoorRow
                    id="reset"
                    ends
                    danger
                    label="Reset Chat"
                    line="Start again from the Opening"
                    off={busy || !chat.playable}
                    whyOff={chat.playable ? busyWhy : 'The Story has empty fields'}
                    onTap={choose(props.onReset)}
                />
            </ul>
        </>
    );
}

/** "Characters message first" is read each time what needs it opens: it does not come with the Chat (.scratch/reach-outs/spec.md). */
function useReachOutHours(chat: Chat) {
    const [hours, setHours] = useState<ReachOutHours | undefined>(undefined);
    useEffect(() => {
        let live = true;
        reachOutApi.get(chat.storyId, chat.id).then(
            (setting) => live && setHours(setting.afterHours),
            () => undefined,
        );
        return () => {
            live = false;
        };
    }, [chat.storyId, chat.id]);
    return [hours, setHours] as const;
}

function ReachOut({ chat, trail }: Props) {
    const [hours, setHours] = useReachOutHours(chat);
    return <ReachOutForm storyId={chat.storyId} chatId={chat.id} hours={hours} onSaved={setHours} onDone={trail.back} />;
}

/** The Chat's switches, each with what it does; their values and defaults are the API's. */
function Runs({ chat, busy, busyWhy, trail, ...props }: Props) {
    const [hours] = useReachOutHours(chat);
    const off = { off: busy, whyOff: busyWhy };
    return (
        <ul className={ROWS}>
            <DoorSwitch id="diaries" label="Characters keep diaries" line="They write now and then as you play" on={chat.autoDiary} {...off} onChange={props.onSetAutoDiary} />
            <DoorSwitch id="think" label="Characters think for themselves" line="Each thinks before they reply" on={chat.characterThoughts} {...off} onChange={props.onSetCharacterThoughts} />
            <DoorSwitch id="live" label="Characters live their own lives" line="Those away from the scene act on their own" whole on={chat.charactersLive ?? true} {...off} onChange={props.onSetCharactersLive} />
            {/* Archived, the setting stays but nobody writes (.scratch/archive-a-chat/spec.md). */}
            <DoorRow
                id="reach"
                label="Characters message first"
                line={chat.archivedAt && hours ? `${reachOutSummary(hours)} · paused while archived` : reachOutSummary(hours)}
                onTap={() => trail.push('reach')}
            />
            <DoorSwitch id="check" label="Check each reply" line="Fixes slips before it shows; slower" on={chat.checkReplies ?? true} {...off} onChange={props.onSetCheckReplies} />
            {/* The way back from "Not yet", which stops the suggestions in this Chat. Not there in a Story with Endings of its author's. */}
            {chat.endingSuggestions !== null && (
                <DoorSwitch id="ending" label="Suggest an ending" line="When the story seems to have closed" on={chat.endingSuggestions} {...off} onChange={props.onSetEndingSuggestions} />
            )}
            <DoorSwitch id="cast" label="Show the whole cast" line="Off, only those you have met show" on={!(chat.hideUnmet ?? false)} {...off} onChange={(on) => props.onSetHideUnmet(!on)} />
            {/* Beside what spends it, once on the page. */}
            <DoorSwitch id="dress" label="Dress the stage" line="Draws places, weather and outfits · up to 20 pictures a day" whole on={chat.dressStage ?? false} {...off} onChange={props.onSetDressStage} />
            <li className="border-t-0 empty:hidden">
                <PictureCreditBand usedUpToo className="mb-3" />
            </li>
        </ul>
    );
}

'use client';

import Link from 'next/link';
import { FormEvent, ReactNode, Ref, useEffect, useId, useState } from 'react';

import { COLUMN, TEXT_BOX } from '@/components/chat/chat-classes';
import { EPILOGUE_COST } from '@/components/chat/ending-banner';
import { useApiQuery } from '@/components/connection';
import { NovelGlyph } from '@/components/chat/chat-glyphs';
import { ChevronLeftIcon, ChevronRightIcon, MapIcon, MoreIcon, SearchIcon } from '@/components/icons';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { ConfirmDialog } from '@/components/sheet/confirm-dialog';
import { Sheet } from '@/components/sheet/sheet';
import { Cast, characterColour, Portraits } from '@/lib/character-colour';
import { bookHref } from '@/lib/book';
import { Chat, chatApi, messageHref } from '@/lib/chat';
import { PersonaList } from '@/lib/persona';
import { NotMetYet } from '@/components/chat/not-met-yet';
import { NOTEBOOK_MAX, NotebookForm, notebookSummary } from '@/components/chat/notebook-form';
import { useAutosave } from '@/components/story-editor/autosave';
import { ReachOutForm } from '@/components/chat/reach-out-form';
import { reachOutApi, ReachOutHours, reachOutSummary } from '@/lib/reach-out';

const RESET_QUESTION = 'Clear every Message and start this Chat over from the Opening?';
// It says what it costs (docs/ui-audit-2026-11-16.md L7): an Epilogue is a reply from the play model, and a long one.
const END_QUESTION = `End the story here? The Narrator writes an epilogue from where it stands. You can still play on after it. ${EPILOGUE_COST}`;

/** A round 44px icon button in the bar: ‹ back and ⋯. */
const BAR_ICON = [
    'bare-button grid size-11 shrink-0 place-items-center rounded-full text-text',
    'cursor-pointer press focus-ring active:bg-surface-raised',
    'aria-pressed:text-accent',
].join(' ');

/**
 * The Visual novel view's toggle: its icon and the word "Novel", 44px tall
 * (docs/ui-audit-2026-11-13.md, M2: the figure alone did not say what it did).
 */
const BAR_TOGGLE = [
    'bare-button inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-transparent px-2.5',
    'text-xs font-semibold text-text',
    'cursor-pointer press focus-ring active:bg-surface-raised',
    // Small text on the tint: the accent made for text, as the composer's pressed tools use.
    'aria-pressed:border-accent-line aria-pressed:bg-accent-soft aria-pressed:text-rewrite-text',
    // The word stays at 320 too: the title keeps more than 72px there (brief 2026-12-08-chat, H4).
].join(' ');

/** A row of the ⋯ menu, a link or a button: 44px, its ring inside (the sheet's edge would clip one outside). */
const ITEM = [
    'bare-button group flex w-full min-h-11 rounded-md px-3 py-2.5',
    'text-left no-underline',
    'cursor-pointer press focus-ring-inset active:bg-surface-raised',
    'disabled:cursor-not-allowed disabled:text-faint',
].join(' ');

/** A menu row's quiet line, cut to one line; the whole of it is in the row's `title` (audit L8). */
const ITEM_SUB = 'max-w-full truncate text-sm group-disabled:text-faint';

/** A sheet's form (Rename, Author's note, Who's in this Chat): a heading over its fields. */
const SHEET_FORM = 'grid gap-3 px-1 pb-1';
const SHEET_TITLE = 'm-0 text-lg';
const SHEET_HINT = '-mt-1 mb-0 text-md text-muted';

/**
 * The worn identity (spec: stories 44–45): the Story's Role or any Persona, swappable at any
 * time. The next User Message is written as it; earlier ones keep the name they were sent under.
 * The menu stays open after a swap, so arrowing through the list by keyboard never closes it.
 */
function IdentitySwap({
    chat,
    disabled,
    onSwap,
}: {
    chat: Chat;
    disabled: boolean;
    onSwap(personaId: number | null): void;
}) {
    const personas = useApiQuery<PersonaList>('/personas');
    const options =
        personas.status === 'ready'
            ? personas.data.personas.map(({ id, name }) => ({ id, name }))
            : [];
    // The worn Persona stays selectable while the list loads.
    if (chat.personaId !== null && !options.some((option) => option.id === chat.personaId)) {
        options.unshift({ id: chat.personaId, name: chat.identityName });
    }
    return (
        // The row holds a picker, so the row itself is not a tap target.
        <label className="flex w-full flex-col items-start rounded-md px-3 py-2.5 text-text">
            <span className="font-semibold">Playing as</span>
            {/* 44px tall, its edge 3:1 (audit M34, H14). */}
            <select
                className="mt-1.5 min-h-11 w-full rounded-sm border border-field-line bg-bg px-2.5 py-2 font-[inherit] text-text"
                value={chat.personaId ?? ''}
                disabled={disabled}
                onChange={(event) =>
                    onSwap(event.target.value === '' ? null : Number(event.target.value))
                }
            >
                <option value="">{chat.roleName} (Role)</option>
                {options.map((option) => (
                    <option key={option.id} value={option.id}>
                        {option.name}
                    </option>
                ))}
            </select>
        </label>
    );
}

/** Rename in place of the menu's rows; the sheet stays open, so the box can take focus at once. */
function RenameForm({ title, onSave }: { title: string; onSave(title: string): void }) {
    const [value, setValue] = useState(title);
    const save = (event: FormEvent) => {
        event.preventDefault();
        if (value.trim() !== '') onSave(value.trim());
    };
    return (
        <form className={SHEET_FORM} onSubmit={save}>
            <h2 className={SHEET_TITLE}>Rename Chat</h2>
            <input
                type="text"
                className={TEXT_BOX}
                aria-label="Chat title"
                value={value}
                autoFocus
                maxLength={200}
                onChange={(event) => setValue(event.target.value)}
            />
            <button type="submit" className="button w-full" disabled={value.trim() === ''}>
                Save
            </button>
        </form>
    );
}

/** The API's cap on an Author's note (.scratch/authors-note/spec.md): about 250 tokens. */
export const AUTHORS_NOTE_MAX = 1_000;

/** The menu row's quiet line: the note's first line (the row cuts it to fit), or how to start one. */
function noteSummary(note: string): string {
    const first = note.trim().split('\n')[0]?.trim() ?? '';
    return first === '' ? 'None: steer this Chat in your own words' : first;
}

/**
 * The Author's note in place of the menu's rows, like Rename (.scratch/authors-note/spec.md):
 * the user's own direction for this Chat. The box stops at the API's cap, so a longer paste
 * is cut there and Save never sends more than it accepts.
 */
function AuthorsNoteForm({
    note,
    onSave,
    onCancel,
}: {
    note: string;
    onSave(text: string): void;
    onCancel(): void;
}) {
    const [value, setValue] = useState(note);
    const save = (event: FormEvent) => {
        event.preventDefault();
        onSave(value);
    };
    return (
        <form className={SHEET_FORM} onSubmit={save}>
            <h2 className={SHEET_TITLE}>Author&apos;s note</h2>
            <p className={SHEET_HINT}>Your direction for this Chat. The Narrator reads it every turn.</p>
            <textarea
                className={`${TEXT_BOX} min-h-28 resize-y leading-[1.4]`}
                aria-label="Author's note"
                aria-describedby="authors-note-count"
                placeholder={'Keep it a slow burn.\nIt rains all day.'}
                value={value}
                autoFocus
                rows={5}
                maxLength={AUTHORS_NOTE_MAX}
                onChange={(event) => setValue(event.target.value)}
            />
            <span id="authors-note-count" className="-mt-2 justify-self-end text-sm text-muted tabular-nums">
                {value.length.toLocaleString('en-US')} / {AUTHORS_NOTE_MAX.toLocaleString('en-US')}
            </span>
            <button type="submit" className="button w-full">
                Save
            </button>
            <div className="grid grid-cols-2 gap-2">
                <button type="button" className="button button-quiet" disabled={note === ''} onClick={() => onSave('')}>
                    Clear
                </button>
                <button type="button" className="button button-quiet" onClick={onCancel}>
                    Cancel
                </button>
            </div>
        </form>
    );
}

/** Names in a sentence: "Mira", "Mira and Kai", "Mira, Kai and Oren". */
function nameList(names: string[]): string {
    return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The menu row's quiet line (.scratch/speaker-controls/spec.md): "Everyone is in", or who is sitting out. */
function sittingOutSummary(names: string[]): string {
    if (names.length === 0) return 'Everyone is in';
    return `${nameList(names)} ${names.length === 1 ? 'is' : 'are'} sitting out`;
}

/** A pill that says On, In the story, or the like: the accent fill while on. */
const PILL_ON = 'border-accent-fill bg-accent-fill text-accent-text';
const PILL_OFF = 'border-field-line text-muted';

/**
 * "Who's in this Chat" in place of the menu's rows (.scratch/speaker-controls/spec.md): every
 * Character with their Portrait, name and a switch between "In the story" and "Sitting out".
 * Each switch saves the whole set at once, as a write; the sheet stays open, so several can be
 * switched in a row, and the switches wait while a turn or a write is in flight.
 */
function WhosInForm({
    chat,
    cast,
    characters,
    unmet,
    portraits,
    busy,
    error,
    onSave,
}: {
    chat: Chat;
    cast: Cast;
    characters: readonly { id: number; name: string }[];
    unmet: boolean;
    portraits: Portraits;
    busy: boolean;
    error: string | null;
    onSave(characterIds: number[]): void;
}) {
    const toggle = (characterId: number) => {
        const out = chat.sittingOut.includes(characterId);
        onSave(out ? chat.sittingOut.filter((id) => id !== characterId) : [...chat.sittingOut, characterId]);
    };
    return (
        <div className={SHEET_FORM}>
            <h2 className={SHEET_TITLE}>Who&apos;s in this Chat</h2>
            <p className={SHEET_HINT}>Tap a name to bring someone in or send them away. Someone sitting out takes no part in the story until you bring them back.</p>
            <ul className="m-0 grid list-none gap-1 p-0" aria-busy={busy}>
                {characters.map((character) => {
                    const inStory = !chat.sittingOut.includes(character.id);
                    const nameId = `who-${character.id}`;
                    const switchId = `who-${character.id}-switch`;
                    return (
                        <li key={character.id} className="flex min-h-12 items-center gap-3">
                            <CharacterPortrait
                                name={character.name}
                                colour={characterColour(character.id, cast)}
                                portrait={portraits[character.id]}
                                className="size-9 shrink-0 text-base"
                            />
                            <span id={nameId} className="min-w-0 flex-1 truncate font-semibold" title={character.name}>
                                {character.name}
                            </span>
                            <button
                                id={switchId}
                                type="button"
                                role="switch"
                                aria-checked={inStory}
                                // The name, then the words on the switch (audit L10: what is seen is in what is said).
                                aria-labelledby={`${nameId} ${switchId}`}
                                className={`bare-button min-h-11 min-w-30 shrink-0 cursor-pointer rounded-full border px-3 py-2 text-md font-semibold press focus-ring disabled:cursor-not-allowed disabled:opacity-55 ${inStory ? `${PILL_ON} before:content-['✓_']` : PILL_OFF}`}
                                disabled={busy}
                                onClick={() => toggle(character.id)}
                            >
                                {/* A mark besides the colour, so on and off differ without it (page 8). */}
                                {inStory ? 'In the story' : 'Sitting out'}
                            </button>
                        </li>
                    );
                })}
                {/* The rest stay a surprise; "Show the whole cast" lets one sit out (.scratch/hide-characters-not-met/spec.md). */}
                {unmet && <NotMetYet as="li" className="flex min-h-12 items-center" />}
            </ul>
            {error && (
                <p role="alert" className="turn-error">
                    {error}
                </p>
            )}
        </div>
    );
}

/** One row of the ⋯ menu: a bold label with a quiet line under it, cut to one line unless `whole`. */
function MenuText({ label, sub, danger = false, whole = false }: { label: string; sub: string; danger?: boolean; whole?: boolean }) {
    return (
        <>
            <span className="font-semibold">{label}</span>
            <span className={`${ITEM_SUB} ${whole ? 'whitespace-normal' : ''} ${danger ? 'text-danger' : 'text-muted'}`}>{sub}</span>
        </>
    );
}

interface MenuButtonProps {
    onClick(): void;
    disabled?: boolean;
    danger?: boolean;
    /** The whole quiet line, where the row cuts it. */
    title?: string;
    children: ReactNode;
}

function MenuButton({ onClick, disabled, danger, title, children }: MenuButtonProps) {
    return (
        <button
            type="button"
            className={`${ITEM} flex-col items-start ${danger ? 'text-danger' : 'text-text'}`}
            onClick={onClick}
            disabled={disabled}
            title={title}
        >
            {children}
        </button>
    );
}

/** A link row of the ⋯ menu. */
const LINK_ITEM = `${ITEM} flex-col items-start text-text`;

/** A group's small heading in the ⋯ menu (docs/ui-audit-2026-11-13.md, M5: Go to, This Chat). */
const GROUP_LABEL = 'm-0 px-3 text-xs font-semibold tracking-wide text-muted uppercase';

/** A "Go to" tile: an icon over its word, a third of the sheet wide and 64px tall. */
const TILE = [
    'bare-button flex min-h-16 flex-col items-center justify-center gap-1 rounded-md',
    'border border-line bg-surface px-1 py-2',
    'text-sm font-semibold text-text no-underline',
    'cursor-pointer press focus-ring-inset active:bg-surface-raised',
].join(' ');

/** A switch's track and knob, inside an ITEM (its `group`): 3:1 when off, the accent when on (like Show Bonds). */
const SWITCH_TRACK =
    'relative h-6 w-10 shrink-0 rounded-full border border-field-line bg-quiet-fill group-aria-checked:border-accent-fill group-aria-checked:bg-accent-fill motion-safe:transition-colors motion-safe:duration-base';
const SWITCH_KNOB =
    'absolute top-0.5 left-0.5 size-4 rounded-full bg-text group-aria-checked:translate-x-4 group-aria-checked:bg-accent-text motion-safe:transition-transform motion-safe:duration-base';

/** The tiles' 22px line icons. */
function Glyph({ children }: { children: ReactNode }) {
    return (
        <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-accent"
        >
            {children}
        </svg>
    );
}

/** Memory: a page with lines. */
function MemoryGlyph() {
    return (
        <Glyph>
            <path d="M6 3h9l3 3v15H6z" />
            <path d="M9 10h6M9 14h6M9 18h4" />
        </Glyph>
    );
}

/** Dashboard: three bars. */
function DashboardGlyph() {
    return (
        <Glyph>
            <path d="M5 20v-8M12 20V5M19 20v-6" />
        </Glyph>
    );
}

/** Gallery: a picture with a hill and a sun. */
function GalleryGlyph() {
    return (
        <Glyph>
            <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
            <circle cx="9" cy="10" r="1.6" />
            <path d="m4 18 5-5 4 4 2.5-2.5L20 18" />
        </Glyph>
    );
}

interface ChatTopBarProps {
    chat: Chat;
    /** The Story's Character ids in cast order, which pick each Character's colour. */
    cast: Cast;
    /** The Story's Characters in cast order, for "Who's in this Chat"; only those met in a Chat that hides the unmet. */
    characters: readonly { id: number; name: string }[];
    /** Some Characters are left out as not met yet (.scratch/hide-characters-not-met/spec.md): "Who's in this Chat" says so once. */
    unmet?: boolean;
    portraits: Portraits;
    /** The last write's error, shown in "Who's in this Chat" while it is open. */
    error: string | null;
    /** A turn or a write is in flight, or a Message is being edited. */
    busy: boolean;
    /** The Scene strip is hidden on this device, so the menu offers it back. */
    stripHidden: boolean;
    onShowStrip(): void;
    /** Opens the Chapters, with Move on (.scratch/scene-chapters/spec.md); left out where the Story has no Scenes. */
    onOpenChapters?(): void;
    /** Shows "Previously on…", the recap of where the story stands (.scratch/previously-on/spec.md). */
    onOpenRecap?(): void;
    /** Opens Lore from this Chat: new Lore entries suggested from what it has established (.scratch/lore-from-chat/spec.md). */
    onOpenLoreSuggestions?(): void;
    onSwapIdentity(personaId: number | null): void;
    onOpenMemory(): void;
    onRename(title: string): void;
    /** Saves the Author's note; an empty text clears it. */
    onSetAuthorsNote(text: string): void;
    /** The Player's notebook as the API saved it, so the Chat holds it without being read again. */
    onNotebookSaved(notebook: string): void;
    /** Saves who is sitting out, the whole set at once. */
    onSetSittingOut(characterIds: number[]): void;
    /** Turns Read replies aloud on or off. */
    onSetAutoRead(autoRead: boolean): void;
    /** Turns the Judge's suggested Endings on or off in this Chat. */
    onSetEndingSuggestions(on: boolean): void;
    /** Turns the Characters' own Diary entries on or off in this Chat. */
    onSetAutoDiary(on: boolean): void;
    /** Dresses the stage as the story goes, or stops (.scratch/dressed-stage/spec.md). */
    onSetDressStage(on: boolean): void;
    /** Turns the Characters' Thoughts before each reply on or off in this Chat. */
    onSetCharacterThoughts(on: boolean): void;
    /** Turns the check of each reply before it is shown on or off in this Chat. */
    onSetCheckReplies(on: boolean): void;
    onSetCharactersLive(on: boolean): void;
    /** Turns hiding the Characters not met yet on or off in this Chat ("Show the whole cast" is its opposite). */
    onSetHideUnmet(on: boolean): void;
    onReset(): void;
    /** Archives the Chat (.scratch/archive-a-chat/spec.md): out of the Chat list, kept whole; the screen then says so. */
    onArchive(): void;
    /** Asks for the story's Epilogue (.scratch/endings/spec.md); the menu asks first. */
    onEndStory(): void;
    /** Whether an Epilogue can be asked for now: not blocked, no Message waiting for its reply, and the newest reply is not one. */
    canEndStory: boolean;
    /** Opens the Watch sheet (.scratch/watch-mode/spec.md); left out, the menu has no Watch. */
    onWatch?(): void;
    /** Whether Watch can start now: as a Continue, with no Sudden event under way and none running. */
    canWatch?: boolean;
    /** Counts the asks for "Who's in this Chat" from outside the menu; each new one opens it. */
    whoRequest?: number;
    /** The Visual novel view is on (.scratch/chat-looks/spec.md); the toggle sits between the title and ⋯. */
    novel?: boolean;
    onToggleNovel?(): void;
    /** ⋯, for focus to come back to (hiding the Scene strip, which ⋯ brings back). */
    menuButtonRef?: Ref<HTMLButtonElement>;
    /** The Visual novel view's toggle, for focus to come back to after leaving the view. */
    novelToggleRef?: Ref<HTMLButtonElement>;
    /** 🔍 Opens "Find in this Chat": Search and Bookmarks (.scratch/chat-search/spec.md). */
    onOpenFind?(): void;
    /** "Show the Chat tour" in the menu: sets the tour back to not seen and opens it. */
    onShowTour?(): void;
}

/**
 * One thin row above the thread (spec: "Top bar"): back to the Story's Chats, the Chat's title
 * with the worn identity under it, and ⋯, which opens a bottom sheet with everything else.
 * Reset sits last in the danger style and asks first.
 */
export function ChatTopBar({
    chat,
    cast,
    characters,
    unmet = false,
    portraits,
    error,
    busy,
    stripHidden,
    onShowStrip,
    onOpenChapters,
    onOpenRecap,
    onOpenLoreSuggestions,
    onSwapIdentity,
    onOpenMemory,
    onRename,
    onSetAuthorsNote,
    onNotebookSaved,
    onSetSittingOut,
    onSetAutoRead,
    onSetEndingSuggestions,
    onSetAutoDiary,
    onSetDressStage,
    onSetCharacterThoughts,
    onSetCheckReplies,
    onSetCharactersLive,
    onSetHideUnmet,
    onReset,
    onArchive,
    onEndStory,
    canEndStory,
    onWatch,
    canWatch = false,
    whoRequest = 0,
    novel = false,
    onToggleNovel,
    menuButtonRef,
    novelToggleRef,
    onOpenFind,
    onShowTour,
}: ChatTopBarProps) {
    const [menu, setMenu] = useState<'closed' | 'menu' | 'rename' | 'note' | 'notebook' | 'who' | 'reach'>('closed');
    // The Player's notebook saves itself (.scratch/players-notebook/spec.md); the autosave lives here,
    // past the sheet, so a save sent as the sheet closes still lands in the Chat.
    const notebookSave = useAutosave();
    const [notebookDraft, setNotebookDraft] = useState<string | null>(null);
    const notebookText = notebookDraft ?? chat.notebook;
    const typeNotebook = (text: string) => {
        setNotebookDraft(text);
        // Past the cap the API would refuse it: kept here, and saved once it is short enough.
        if (text.length > NOTEBOOK_MAX) {
            notebookSave.cancel('notebook');
            return;
        }
        notebookSave.queue(
            'notebook',
            () => chatApi.setNotebook(chat.storyId, chat.id, text),
            (saved) => {
                onNotebookSaved(saved.notebook);
                // Typing since keeps its own draft until its own save lands.
                setNotebookDraft((draft) => (draft === text ? null : draft));
            },
        );
    };
    // "Characters message first" (.scratch/reach-outs/spec.md): read each time the menu opens.
    const [reachOutHours, setReachOutHours] = useState<ReachOutHours | undefined>(undefined);
    const menuOpen = menu !== 'closed';
    useEffect(() => {
        if (!menuOpen) return;
        let live = true;
        reachOutApi.get(chat.storyId, chat.id).then(
            (setting) => live && setReachOutHours(setting.afterHours),
            () => undefined,
        );
        return () => {
            live = false;
        };
    }, [menuOpen, chat.storyId, chat.id]);
    const sittingOutNames = chat.sittingOut.flatMap((id) => characters.find((character) => character.id === id)?.name ?? []);
    const [confirming, setConfirming] = useState(false);
    const [ending, setEnding] = useState(false);
    const close = () => setMenu('closed');
    // The Character row's "Who's here" opens the same sheet (.scratch/speaker-controls/spec.md).
    useEffect(() => {
        if (whoRequest) setMenu('who');
    }, [whoRequest]);
    /** Closes the menu, then runs the choice, so a drawer or dialog it opens takes the focus. */
    const choose = (action: () => void) => () => {
        close();
        action();
    };
    const note = noteSummary(chat.authorsNote);
    const sittingOut = sittingOutSummary(sittingOutNames);
    const thisChatId = useId();

    return (
        <>
            {/* At most 56px; half-way into the page's side padding on a phone; the page colour, so a Backdrop shows behind the Messages only. */}
            <header className={`flex max-h-14 max-lg:-mx-4 max-lg:px-2 min-h-12 shrink-0 items-center gap-1 border-b border-line bg-bg py-1 ${COLUMN}`}>
                <Link href={`/stories/${chat.storyId}/chats`} className={BAR_ICON} aria-label="Back to Chats" title="Back to Chats">
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                {/* Cut to one line each; the whole title and name are in their `title` (audit L8). */}
                <div className="flex min-w-0 flex-1 flex-col leading-tight">
                    <h1 className="m-0 truncate text-note font-bold" title={chat.title}>
                        {chat.title}
                    </h1>
                    <span className="truncate text-xs text-muted" title={`as ${chat.identityName}`}>
                        as {chat.identityName}
                    </span>
                </div>
                {onOpenFind && (
                    <button type="button" className={BAR_ICON} aria-label="Search this Chat" title="Search this Chat" aria-haspopup="dialog" onClick={onOpenFind}>
                        <SearchIcon size={21} strokeWidth={2} />
                    </button>
                )}
                {/* Under 340px the Title would drop under 72px: the door lives in the Chat menu only there (brief fallback). 2px tighter at each side keeps 72px at 360. The Map of the Story's Places: icon only, named by its label (brief 2026-12-10-story-map-step-1, section 1). */}
                <Link
                    href={`/stories/${chat.storyId}/map?chat=${chat.id}`}
                    className={`${BAR_ICON} -mx-0.5 max-[339px]:hidden`}
                    aria-label="Map"
                    title="Map: the Story's Places and who is here"
                >
                    <MapIcon size={22} strokeWidth={2} />
                </Link>
                {onToggleNovel && (
                    // The word stays when it is on too: that is when a person needs it to get back (brief 2026-12-08-chat, H2, H3).
                    <button
                        ref={novelToggleRef}
                        type="button"
                        className={BAR_TOGGLE}
                        aria-label={novel ? 'Novel, back to the full Chat' : 'Novel, visual novel view'}
                        title={novel ? 'Back to the full Chat' : 'Visual novel view: one part of the story at a time. Free.'}
                        aria-pressed={novel}
                        onClick={onToggleNovel}
                    >
                        <NovelGlyph on={novel} />
                        <span>Novel</span>
                    </button>
                )}
                <button
                    ref={menuButtonRef}
                    type="button"
                    className={BAR_ICON}
                    aria-label="Chat menu"
                    title="Chat menu"
                    aria-haspopup="dialog"
                    aria-expanded={menu !== 'closed'}
                    onClick={() => setMenu('menu')}
                >
                    <MoreIcon size={22} />
                </button>
            </header>

            {menu !== 'closed' && (
                <Sheet
                    label={
                        menu === 'rename'
                            ? 'Rename Chat'
                            : menu === 'note'
                              ? "Author's note"
                              : menu === 'notebook'
                                ? 'Notebook'
                              : menu === 'who'
                                ? "Who's in this Chat"
                                : menu === 'reach'
                                  ? 'Characters message first'
                                  : 'Chat menu'
                    }
                    onClose={close}
                >
                    {menu === 'rename' ? (
                        <RenameForm
                            title={chat.title}
                            onSave={(title) => {
                                close();
                                onRename(title);
                            }}
                        />
                    ) : menu === 'note' ? (
                        <AuthorsNoteForm
                            note={chat.authorsNote}
                            onSave={(text) => {
                                close();
                                onSetAuthorsNote(text);
                            }}
                            onCancel={close}
                        />
                    ) : menu === 'notebook' ? (
                        <NotebookForm value={notebookText} autosave={notebookSave} onChange={typeNotebook} />
                    ) : menu === 'reach' ? (
                        <ReachOutForm
                            storyId={chat.storyId}
                            chatId={chat.id}
                            hours={reachOutHours}
                            onSaved={setReachOutHours}
                            onDone={() => setMenu('menu')}
                        />
                    ) : menu === 'who' ? (
                        <WhosInForm
                            chat={chat}
                            cast={cast}
                            characters={characters}
                            unmet={unmet}
                            portraits={portraits}
                            busy={busy}
                            error={error}
                            onSave={onSetSittingOut}
                        />
                    ) : (
                        // One column that may shrink below its content (docs/ui-audit-2026-11-17.md, H1): a row's
                        // truncated sub-line widened the whole sheet past the screen.
                        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 [&>*]:min-w-0">
                            {/* Other places for this Chat, as three tiles, then where a Branch came from. */}
                            <nav aria-label="Go to" className="grid grid-cols-[minmax(0,1fr)] gap-1 [&>*]:min-w-0">
                                <h2 className={GROUP_LABEL} aria-hidden="true">
                                    Go to
                                </h2>
                                <div className="grid grid-cols-3 gap-2">
                                    <button type="button" className={TILE} onClick={choose(onOpenMemory)}>
                                        <MemoryGlyph />
                                        Memory
                                    </button>
                                    <Link href={`/stories/${chat.storyId}/chats/${chat.id}/dashboard`} className={TILE}>
                                        <DashboardGlyph />
                                        Dashboard
                                    </Link>
                                    <Link href={`/stories/${chat.storyId}/gallery?chat=${chat.id}`} className={TILE}>
                                        <GalleryGlyph />
                                        Gallery
                                    </Link>
                                </div>
                                {/* The same door with its word, for those who never saw the icon's tour row. */}
                                <Link href={`/stories/${chat.storyId}/map?chat=${chat.id}`} className={`${ITEM} flex-row items-center gap-2 text-text`}>
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        <MenuText label="Map" sub="The Story's Places and who is here" />
                                    </span>
                                    <ChevronRightIcon size={18} className="shrink-0 text-muted" />
                                </Link>
                                {chat.branchedFrom && (
                                    // A Branch leads back to where the two Chats part (.scratch/branch/spec.md).
                                    <Link
                                        href={
                                            chat.branchedFrom.messageId === null
                                                ? `/stories/${chat.storyId}/chats/${chat.branchedFrom.chatId}`
                                                : messageHref(chat.storyId, chat.branchedFrom.chatId, chat.branchedFrom.messageId)
                                        }
                                        className={`${ITEM} flex-row items-center gap-2 text-text`}
                                    >
                                        <span className="flex min-w-0 flex-1 flex-col items-start">
                                            <MenuText label={`Branched from ${chat.branchedFrom.title}`} sub="Back to where the two Chats part" />
                                        </span>
                                        <ChevronRightIcon size={18} className="shrink-0 text-muted" />
                                    </Link>
                                )}
                            </nav>
                            {/* Its name and its text, then how it plays; Read replies aloud stays the last row before Reset. */}
                            <section aria-labelledby={thisChatId} className="grid grid-cols-[minmax(0,1fr)] gap-0.5 [&>*]:min-w-0">
                                <h2 id={thisChatId} className={GROUP_LABEL}>
                                    This Chat
                                </h2>
                                <MenuButton onClick={() => setMenu('rename')} disabled={busy} title={chat.title}>
                                    <MenuText label="Rename" sub={chat.title} />
                                </MenuButton>
                                {/* A plain link: the API answers it as an attachment, so the page stays put. */}
                                <a
                                    href={`/api/stories/${chat.storyId}/chats/${chat.id}/transcript`}
                                    className={LINK_ITEM}
                                    download
                                    onClick={close}
                                >
                                    <MenuText label="Download as text" sub="The whole Chat as a .txt file" />
                                </a>
                                <IdentitySwap chat={chat} disabled={busy} onSwap={onSwapIdentity} />
                                {stripHidden && (
                                    <MenuButton onClick={choose(onShowStrip)}>
                                        <MenuText label="Show Scene strip" sub="The current Scene and its goal" />
                                    </MenuButton>
                                )}
                                {onOpenRecap && (
                                    <MenuButton onClick={choose(onOpenRecap)}>
                                        <MenuText label="Previously on…" sub="Where the story stands" />
                                    </MenuButton>
                                )}
                                {onOpenLoreSuggestions && (
                                    <MenuButton onClick={choose(onOpenLoreSuggestions)}>
                                        <MenuText label="Lore from this Chat" sub="New world details for the Story's Lore" />
                                    </MenuButton>
                                )}
                                {onOpenChapters && (
                                    <MenuButton onClick={choose(onOpenChapters)}>
                                        <MenuText label="Chapters" sub="Each Scene so far, and Move on" />
                                    </MenuButton>
                                )}
                                {/* The Book (.scratch/chat-novel/spec.md) is made of the Chapters, so it shows where they do. */}
                                {onOpenChapters && (
                                    <Link href={bookHref(chat.storyId, chat.id)} className={LINK_ITEM} onClick={close}>
                                        <MenuText label="Book" sub="Your Chat as a novel, a chapter per Scene" />
                                    </Link>
                                )}
                                <MenuButton onClick={() => setMenu('note')} disabled={busy} title={note}>
                                    <MenuText label="Author's note" sub={note} />
                                </MenuButton>
                                {/* .scratch/players-notebook/spec.md: private notes no prompt reads; the quiet line says it has some. */}
                                <MenuButton onClick={() => setMenu('notebook')} title={notebookSummary(notebookText)}>
                                    <MenuText label="Notebook" sub={notebookSummary(notebookText)} />
                                </MenuButton>
                                <MenuButton onClick={() => setMenu('who')} title={sittingOut}>
                                    <MenuText label="Who's in this Chat" sub={sittingOut} />
                                </MenuButton>
                                {/* The Chat tour again (brief 2026-12-08-chat, section 9.5): the menu closes, then the tour opens. */}
                                {onShowTour && (
                                    <MenuButton onClick={choose(onShowTour)}>
                                        <MenuText label="Show the Chat tour" sub="A short tour of the buttons." />
                                    </MenuButton>
                                )}
                                {/* A real switch (M5): a track and a knob, not a pill. The menu stays open. */}
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={chat.autoRead}
                                    className={`${ITEM} flex-row items-center gap-3 text-text`}
                                    disabled={busy}
                                    onClick={() => onSetAutoRead(!chat.autoRead)}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        <MenuText label="Read replies aloud" sub="New replies play by themselves" />
                                    </span>
                                    <span aria-hidden="true" className={SWITCH_TRACK}>
                                        <span className={SWITCH_KNOB} />
                                    </span>
                                </button>
                                {/*
                                  * The way back from "Not yet" (docs/ui-audit-2026-11-16.md M1): it stopped the suggestions in this
                                  * Chat and only a Reset brought them back. Not there in a Story with Endings of its author's.
                                  */}
                                {chat.endingSuggestions !== null && (
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={chat.endingSuggestions}
                                        className={`${ITEM} flex-row items-center gap-3 text-text`}
                                        disabled={busy}
                                        onClick={() => onSetEndingSuggestions(!chat.endingSuggestions)}
                                    >
                                        <span className="flex min-w-0 flex-1 flex-col items-start">
                                            <MenuText label="Suggest an ending" sub="When the story seems to have closed" />
                                        </span>
                                        <span aria-hidden="true" className={SWITCH_TRACK}>
                                            <span className={SWITCH_KNOB} />
                                        </span>
                                    </button>
                                )}
                                {/* The Characters' own Diary entries (.scratch/diary/spec.md): on by default; off, they write only when asked. */}
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={chat.autoDiary}
                                    className={`${ITEM} flex-row items-center gap-3 text-text`}
                                    disabled={busy}
                                    onClick={() => onSetAutoDiary(!chat.autoDiary)}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        <MenuText label="Characters keep diaries" sub="They write now and then as you play" />
                                    </span>
                                    <span aria-hidden="true" className={SWITCH_TRACK}>
                                        <span className={SWITCH_KNOB} />
                                    </span>
                                </button>
                                {/* Each Character thinks before a reply (.scratch/character-minds/spec.md): on by default. */}
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={chat.characterThoughts}
                                    className={`${ITEM} flex-row items-center gap-3 text-text`}
                                    disabled={busy}
                                    onClick={() => onSetCharacterThoughts(!chat.characterThoughts)}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        <MenuText label="Characters think for themselves" sub="Each thinks before they reply" />
                                    </span>
                                    <span aria-hidden="true" className={SWITCH_TRACK}>
                                        <span className={SWITCH_KNOB} />
                                    </span>
                                </button>
                                {/* Each reply checked before it shows, and written again when it slips (.scratch/characters-think-first/spec.md): on by default. */}
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={chat.checkReplies ?? true}
                                    className={`${ITEM} flex-row items-center gap-3 text-text`}
                                    disabled={busy}
                                    onClick={() => onSetCheckReplies(!(chat.checkReplies ?? true))}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        <MenuText label="Check each reply" sub="Fixes slips before it shows; slower" />
                                    </span>
                                    <span aria-hidden="true" className={SWITCH_TRACK}>
                                        <span className={SWITCH_KNOB} />
                                    </span>
                                </button>
                                {/* .scratch/hide-characters-not-met/spec.md: on shows everyone; off (new Chats) shows only those met. */}
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={!(chat.hideUnmet ?? false)}
                                    className={`${ITEM} flex-row items-center gap-3 text-text`}
                                    disabled={busy}
                                    onClick={() => onSetHideUnmet(!(chat.hideUnmet ?? false))}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        <MenuText label="Show the whole cast" sub="Off, only those you have met show" />
                                    </span>
                                    <span aria-hidden="true" className={SWITCH_TRACK}>
                                        <span className={SWITCH_KNOB} />
                                    </span>
                                </button>
                                {/* Characters away from the moment do things on their own (.scratch/meanwhile/spec.md): on by default. */}
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={chat.charactersLive ?? true}
                                    className={`${ITEM} flex-row items-center gap-3 text-text`}
                                    disabled={busy}
                                    onClick={() => onSetCharactersLive(!(chat.charactersLive ?? true))}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        <MenuText label="Characters live their own lives" sub="Those away from the scene act on their own" />
                                    </span>
                                    <span aria-hidden="true" className={SWITCH_TRACK}>
                                        <span className={SWITCH_KNOB} />
                                    </span>
                                </button>
                                {/* A Character messages the user first after a while away (.scratch/reach-outs/spec.md): off by default. */}
                                <MenuButton onClick={() => setMenu('reach')} title={reachOutSummary(reachOutHours)}>
                                    {/* Archived, the setting stays but nobody writes (.scratch/archive-a-chat/spec.md). */}
                                    <MenuText
                                        label="Characters message first"
                                        sub={chat.archivedAt && reachOutHours ? `${reachOutSummary(reachOutHours)} · paused while archived` : reachOutSummary(reachOutHours)}
                                    />
                                </MenuButton>
                                {/* The stage follows the story (.scratch/dressed-stage/spec.md): off by default, since it draws. */}
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={chat.dressStage ?? false}
                                    className={`${ITEM} flex-row items-center gap-3 text-text`}
                                    disabled={busy}
                                    onClick={() => onSetDressStage(!(chat.dressStage ?? false))}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col items-start">
                                        {/* Whole on a phone too: the day's limit is at its end. */}
                                        <MenuText whole label="Dress the stage" sub="Draws places, weather and outfits · up to 20 pictures a day" />
                                    </span>
                                    <span aria-hidden="true" className={SWITCH_TRACK}>
                                        <span className={SWITCH_KNOB} />
                                    </span>
                                </button>
                            </section>
                            <div className="border-t border-line pt-1">
                                {/* .scratch/watch-mode/spec.md: the story plays on by itself for a few replies. */}
                                {onWatch && (
                                    <MenuButton onClick={choose(onWatch)} disabled={busy || !canWatch}>
                                        <MenuText label="Watch the story" sub="The Characters play on while you watch" />
                                    </MenuButton>
                                )}
                                <MenuButton onClick={choose(() => setEnding(true))} disabled={busy || !canEndStory}>
                                    <MenuText label="End the story" sub="The Narrator writes an epilogue from here" />
                                </MenuButton>
                                {/* .scratch/archive-a-chat/spec.md: one tap, no question; the band on the screen brings it back. */}
                                {!chat.archivedAt && (
                                    <MenuButton onClick={choose(onArchive)} disabled={busy}>
                                        <MenuText label="Archive" sub="Out of the Chat list, everything kept" />
                                    </MenuButton>
                                )}
                                <MenuButton danger onClick={choose(() => setConfirming(true))} disabled={busy || !chat.playable}>
                                    <MenuText label="Reset Chat" sub="Start again from the Opening" danger />
                                </MenuButton>
                            </div>
                        </div>
                    )}
                </Sheet>
            )}

            {ending && (
                <ConfirmDialog
                    plain
                    question={END_QUESTION}
                    confirmLabel="Write the epilogue"
                    onCancel={() => setEnding(false)}
                    onConfirm={() => {
                        setEnding(false);
                        onEndStory();
                    }}
                />
            )}
            {confirming && (
                <ConfirmDialog
                    question={RESET_QUESTION}
                    confirmLabel="Reset"
                    onCancel={() => setConfirming(false)}
                    onConfirm={() => {
                        setConfirming(false);
                        onReset();
                    }}
                />
            )}
        </>
    );
}

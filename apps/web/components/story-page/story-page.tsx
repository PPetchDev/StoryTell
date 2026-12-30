'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon, MoreIcon } from '@/components/icons';
import { ErrorState } from '@/components/query-state';
import { Sheet, useModalFocus } from '@/components/sheet/sheet';
import { CharacterView } from '@/components/story-page/character-view';
import { LineUp } from '@/components/story-page/line-up';
import { CoverFrame, StoryPageCover } from '@/components/story-page/story-cover';
import { StoryFoot } from '@/components/story-page/story-foot';
import { ApiError, apiFetch, ApiUnreachableError } from '@/lib/api';
import { whenBack } from '@/lib/connection';
import { chatApi, ChatListResponse, chatMadeSince } from '@/lib/chat';
import { useCoverShape, useLikelyCoverShape } from '@/lib/cover-shape';
import { goingBackTo, useReturnPlace } from '@/lib/page-return';
import { placePicturePath, placePictureUrl } from '@/lib/map';
import type { Places } from '@/lib/places';
import { mapHref } from '@/lib/room';
import { openlyShown } from '@/lib/world-map';
import { galleryPath } from '@/lib/snapshot';
import { Story, storyApi, StorySummary, storyTitle } from '@/lib/story';
import { asIntroduced, castOf, CHARACTER_PARAM, chatsLine, lastPlayed, snapshotsLine, storyPageHref } from '@/lib/story-page';
import { useWideScreen } from '@/lib/use-wide-screen';

const backToHome = () => goingBackTo('/');

/**
 * Below 1024px the page runs to the screen's edges, under the clock: it takes back `.page`'s padding, and
 * its width, so on a tablet the Cover and its two plates reach the sides. What is read keeps the column.
 */
const PAGE = 'wide max-lg:-mx-4 max-lg:-mt-[max(1.5rem,env(safe-area-inset-top))] max-lg:[.page:has(>&)]:max-w-none';
/** The page's own column, on a tablet. */
const COLUMN = 'max-lg:mx-auto max-lg:max-w-[40rem]';
const TITLE = 'm-0 font-title text-[1.625rem] leading-[1.15] [overflow-wrap:anywhere] max-[340px]:text-[1.4375rem] lg:text-[2.5rem]';
/** Beside the Cover from 1024px. */
const COLUMNS = 'lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start lg:gap-x-11';

/**
 * The Story page (CONTEXT.md; brief 2026-12-24-app-rework-step-3-home-story-page): what the Story is
 * about and its cast, from where the user goes on with a Chat or starts one.
 */
export function StoryPage({ storyId }: { storyId: number }) {
    const story = useApiQuery<Story>(`/stories/${storyId}`);
    const chats = useApiQuery<ChatListResponse>(`/stories/${storyId}/chats`);
    const failed = story.status === 'error' ? story.error : chats.status === 'error' ? chats.error : null;
    if (failed) {
        return (
            <main>
                <ErrorState
                    title="Couldn't load this Story."
                    error={failed}
                    onRetry={() => {
                        if (story.status === 'error') story.retry();
                        if (chats.status === 'error') chats.retry();
                    }}
                />
                <Link href="/" onClick={backToHome} className="inline-flex min-h-11 items-center">
                    Back to Stories
                </Link>
            </main>
        );
    }
    if (story.status !== 'ready' || chats.status !== 'ready') return <StoryPageLoading storyId={storyId} />;
    return <Loaded story={story.data} chats={chats.data} />;
}

/** The Cover's shape in the Story's colours, and lines where the words will be. */
export function StoryPageLoading({ storyId }: { storyId: number }) {
    const shape = useLikelyCoverShape(storyId);
    return (
        <main className={PAGE}>
            <TopLine past={false} title="" />
            <div role="status" aria-label="Loading the Story…" className={COLUMNS}>
                <CoverFrame storyId={storyId} shape={shape} />
                <div aria-hidden="true" className={`${COLUMN} grid gap-3 px-4 pt-2.5 motion-safe:animate-pulse-soft lg:px-0`}>
                    <div className="h-7 w-3/5 rounded-sm bg-surface-raised" />
                    {['w-full', 'w-full', 'w-4/5'].map((width, line) => (
                        <div key={line} className={`h-4 rounded-sm bg-surface-raised ${width}`} />
                    ))}
                </div>
            </div>
        </main>
    );
}

/** Back and ⋯ in the bar, and ⋯ beside the buttons from 1024px. */
const ICON = 'bare-button press focus-ring pointer-events-auto grid size-11 flex-none cursor-pointer place-items-center rounded-full text-text';
/** On the Cover: a yellow plate that comes from the side of the screen, its inner edge slanted. */
const PLATE = 'bare-button press focus-ring-inset ink-plate pointer-events-auto grid h-[46px] text-accent-text w-[52px] flex-none cursor-pointer place-items-center';
const PLATE_LEFT = `${PLATE} before:-left-2 before:[clip-path:polygon(0_-4px,calc(100%+4px)_-4px,calc(100%-5px)_calc(100%+8px),0_calc(100%+8px))]`;
const PLATE_RIGHT = `${PLATE} before:-right-2 before:[clip-path:polygon(-4px_-4px,100%_-4px,100%_calc(100%+8px),5px_calc(100%+8px))]`;

/**
 * Back and ⋯ on a phone: plates on the Cover, and once it is scrolled past, a bar with the title. It
 * takes no height of its own, so the Cover starts at the top of the screen.
 */
function TopLine({ past, title, more }: { past: boolean; title: string; more?: ReactNode }) {
    return (
        <div className="pointer-events-none sticky top-0 z-nav h-0 lg:hidden">
            <div
                data-story-bar={past ? 'bar' : 'chips'}
                className={`flex overflow-x-clip ${past ? 'pointer-events-auto ink-bar-under h-[calc(62px+env(safe-area-inset-top))] items-center gap-1 px-2 pt-[env(safe-area-inset-top)] pb-1.5' : 'justify-between pt-[calc(14px+env(safe-area-inset-top))]'}`}
            >
                <Link href="/" onClick={backToHome} className={past ? ICON : PLATE_LEFT} aria-label="Back to Stories" title="Back to Stories">
                    <ChevronLeftIcon size={26} strokeWidth={2} />
                </Link>
                {past && (
                    <p aria-hidden="true" className="m-0 min-w-0 flex-1 truncate text-[1.0625rem] font-semibold">
                        {title}
                    </p>
                )}
                {more}
            </div>
        </div>
    );
}

function Loaded({ story, chats }: { story: Story; chats: ChatListResponse }) {
    const shape = useCoverShape(story.id, story.cover?.imagePath ?? null);
    // The Cover's shape is known a moment after the Story: the words wait for it, so nothing jumps.
    return shape === null ? <StoryPageLoading storyId={story.id} /> : <Page story={story} chats={chats} shape={shape} />;
}

/** A copy this new is the one just asked for. */
const COPY_JUST_MADE_MS = 15 * 60_000;

function Page({ story, chats, shape }: { story: Story; chats: ChatListResponse; shape: number }) {
    const router = useRouter();
    const wide = useWideScreen();
    const [busy, setBusy] = useState<'starting' | 'duplicating' | null>(null);
    const [error, setError] = useState<{ of: 'starting' | 'duplicating'; text: string } | null>(null);
    const [menu, setMenu] = useState(false);
    const [past, setPast] = useState(false);
    const cover = useRef<HTMLDivElement>(null);
    const title = storyTitle(story);
    const latest = useMemo(() => lastPlayed(chats.chats), [chats]);
    const cast = useMemo(() => castOf(story.characters), [story]);
    // Both come after the page: the place behind the cast, and how many Snapshots there are.
    const places = useApiQuery<Places>(`/stories/${story.id}/places`);
    const snapshots = useApiQuery<{ snapshots: unknown[] }>(galleryPath(story.id, null));
    const placePath = places.status === 'ready' ? (openlyShown(places.data.places).map((place) => placePicturePath(place.pictures)).find((path) => path !== null) ?? null) : null;
    const placeUrl = placePictureUrl(placePath, 1280);
    const character = useCharacterInHistory(story.id, cast);
    useReturnPlace(storyPageHref(story.id), true);

    useEffect(() => {
        const node = cover.current;
        if (!node) return;
        // Past once only the bar's own height of it is left.
        const seen = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting), { rootMargin: '-62px 0px 0px 0px' });
        seen.observe(node);
        return () => seen.disconnect();
    }, []);

    /** Runs a write, then goes where it leads; a failure is said on the page and frees the buttons. */
    const run = async (kind: 'starting' | 'duplicating', write: () => Promise<string>, found: () => Promise<string | null>, failed: string) => {
        setBusy(kind);
        setError(null);
        try {
            router.push(await write());
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) {
                await whenBack();
                const made = await found().catch(() => null);
                if (made !== null) return router.push(made);
                setError({ of: kind, text: `The connection dropped. ${failed} Try again.` });
            } else setError({ of: kind, text: caught instanceof ApiError ? asIntroduced(caught.message, story.characters) : failed });
            setBusy(null);
        }
    };
    /** Where the write led after all, its answer lost: so nothing is made twice. */
    const madeChat = async () => {
        const made = await chatMadeSince(story.id, chats.chats.map((chat) => chat.id));
        return made === null ? null : `/stories/${story.id}/chats/${made}`;
    };
    const madeCopy = async () => {
        const { stories } = await apiFetch<{ stories: StorySummary[] }>('/stories');
        const copy = stories.filter((one) => one.id > story.id && one.title === `${story.title} (copy)`).sort((a, b) => b.id - a.id)[0];
        return copy && Date.now() - Date.parse(copy.createdAt) < COPY_JUST_MADE_MS ? `/stories/${copy.id}` : null;
    };
    const start = () => {
        // A Story that asks Opening questions asks them first (.scratch/opening-questions/spec.md).
        if ((story.openingQuestions ?? []).length > 0) router.push(`/stories/${story.id}/new-chat`);
        else void run('starting', async () => `/stories/${story.id}/chats/${(await chatApi.create(story.id)).id}`, madeChat, "Couldn't start a Chat.");
    };
    const duplicate = () => {
        setMenu(false);
        void run('duplicating', async () => `/stories/${(await storyApi.duplicate(story.id)).id}`, madeCopy, "Couldn't duplicate the Story.");
    };

    const more = (className: string) => (
        <button type="button" className={className} aria-label="More" title="More" aria-haspopup="dialog" onClick={() => setMenu(true)}>
            <MoreIcon size={26} />
        </button>
    );
    const foot = (
        <StoryFoot
            story={story}
            latestChatId={latest?.id ?? null}
            starting={busy === 'starting'}
            error={error?.of === 'starting' ? error.text : null}
            onStart={() => busy === null && start()}
            wide={wide}
        />
    );
    const rows = <Rows storyId={story.id} chatsText={chatsLine(chats)} snapshots={snapshots.status === 'ready' ? snapshots.data.snapshots.length : snapshots.status} />;

    const closeMenu = () => setMenu(false);
    const menuRows = (
        <ul className="-mx-2 my-0 flex list-none flex-col p-0">
            <li>
                <Link href={`/stories/${story.id}`} className={MENU_ROW}>
                    Edit Story
                </Link>
            </li>
            <li>
                <button type="button" className={`bare-button ${MENU_ROW}`} onClick={duplicate} disabled={busy !== null}>
                    {busy === 'duplicating' ? 'Duplicating…' : 'Duplicate'}
                </button>
            </li>
            <li>
                <Link href={latest ? mapHref(story.id, latest.id) : `/stories/${story.id}/map`} className={MENU_ROW}>
                    World Map
                    <span className="text-sm font-normal text-muted">
                        {latest ? 'Walk into the Places of your latest Chat.' : 'Look at the Places before you start a Chat.'}
                    </span>
                </Link>
            </li>
        </ul>
    );

    return (
        <main className={PAGE}>
            <TopLine past={past} title={title} more={more(past ? ICON : PLATE_RIGHT)} />
            <nav className="breadcrumbs max-lg:hidden" aria-label="Breadcrumb">
                <Link href="/" onClick={backToHome}>
                    <ArrowLeftIcon size={18} />
                    Stories
                </Link>
            </nav>
            <div className={COLUMNS}>
                <div ref={cover}>
                    <StoryPageCover storyId={story.id} cover={story.cover} shape={shape} />
                </div>
                <div className={`${COLUMN} min-w-0 px-4 pt-2.5 lg:px-0 lg:pt-0`}>
                    <h1 className={TITLE}>{title}</h1>
                    {(story.introduction ?? '').trim() !== '' && (
                        <p className="mt-2 mb-0 max-w-[40rem] font-story text-lg leading-[1.7] whitespace-pre-line text-text [overflow-wrap:anywhere] lg:text-[1.1875rem]" data-introduction="">
                            {story.introduction!.trim()}
                        </p>
                    )}
                    {/* Always there, so what it says is read when it comes. */}
                    <div aria-live="polite">
                        {busy === 'duplicating' && <p className="mt-3 mb-0 text-md text-muted">Duplicating…</p>}
                    </div>
                    {error?.of === 'duplicating' && (
                        <p role="alert" className="mt-3 mb-0 text-md text-error-text">
                            {error.text}
                        </p>
                    )}
                    {wide && (
                        <>
                            <div className="mt-5 flex items-end gap-2">
                                <div className="min-w-0 flex-1 max-w-[30rem]">{foot}</div>
                                <div className="relative">
                                    {more(`${ICON} mb-1.5 hover:bg-surface-raised`)}
                                    {menu && <MenuUnder onClose={closeMenu}>{menuRows}</MenuUnder>}
                                </div>
                            </div>
                            <div className="mt-5 max-w-[30rem]">{rows}</div>
                        </>
                    )}
                </div>
            </div>
            {!wide && foot}
            {cast.length > 0 && (
                <div className={`${COLUMN} mt-7 lg:mt-9`}>
                    <LineUp cast={cast} placeUrl={placeUrl} wide={wide} openId={character.openId} onOpen={character.open} />
                </div>
            )}
            {!wide && <div className={`${COLUMN} mt-7 px-4`}>{rows}</div>}
            {character.openId !== null && <CharacterView cast={cast} id={character.openId} placeUrl={placeUrl} onTurn={character.turn} onClose={character.close} />}
            {menu && !wide && (
                <Sheet label="More" title="More" onClose={closeMenu}>
                    {menuRows}
                </Sheet>
            )}
        </main>
    );
}

/** The ⋯ menu from 1024px: under its button, where the pointer is. Escape, or a click beside it, closes it. */
function MenuUnder({ onClose, children }: { onClose(): void; children: ReactNode }) {
    const panel = useRef<HTMLDivElement>(null);
    useModalFocus(panel, onClose);
    return (
        <>
            <div className="fixed inset-0 z-popover" onClick={onClose} />
            <div
                ref={panel}
                role="dialog"
                aria-modal="true"
                aria-label="More"
                tabIndex={-1}
                className="absolute top-full right-0 z-popover mt-1 w-80 rounded-xl border border-line bg-surface px-3 py-2 shadow-lg shadow-shadow outline-none motion-safe:animate-fade-in"
            >
                {children}
            </div>
        </>
    );
}

const MENU_ROW =
    'flex min-h-12 w-full cursor-pointer flex-col items-start justify-center rounded-lg px-2 py-1.5 text-left font-semibold text-text no-underline press focus-ring-inset active:bg-quiet-fill disabled:cursor-progress disabled:text-muted';

const ROW = 'flex min-h-[62px] items-center gap-3 border-t border-line py-2 text-text no-underline [-webkit-tap-highlight-color:transparent] focus-ring-inset hover:bg-surface active:bg-surface';

/** All Chats and Pictures, each only when there is something behind it. */
function Rows({ storyId, chatsText, snapshots }: { storyId: number; chatsText: string | null; snapshots: number | 'loading' | 'error' }) {
    const row = (href: string, label: string, line: string | null) => (
        <Link href={href} className={ROW}>
            <span className="flex min-w-0 flex-1 flex-col">
                <strong className="text-[1.0625rem] leading-snug font-semibold">{label}</strong>
                {line && <span className="text-[0.90625rem] leading-snug text-muted">{line}</span>}
            </span>
            <ChevronRightIcon className="flex-none text-muted" />
        </Link>
    );
    return (
        <>
            {chatsText !== null && row(`/stories/${storyId}/chats`, 'All Chats', chatsText)}
            {/* Not counted (the request failed): the way there stays, without a number. */}
            {snapshots === 'error' ? row(`/stories/${storyId}/gallery`, 'Pictures', null) : typeof snapshots === 'number' && snapshots > 0 && row(`/stories/${storyId}/gallery`, 'Pictures', snapshotsLine(snapshots))}
        </>
    );
}

const OPENED_HERE = 'storytellCharacter';

/**
 * The Character open in full screen, kept in the address (`?character=`) as one step of the
 * browser's history: Android's Back closes it, and a link to it opened cold works too.
 */
function useCharacterInHistory(storyId: number, cast: readonly { id: number }[]) {
    const asked = Number(useSearchParams().get(CHARACTER_PARAM));
    const openId = cast.some((member) => member.id === asked) ? asked : null;
    /** Close was asked and the browser has not gone back yet: a second tap must not leave the page. */
    const closing = useRef(false);
    useEffect(() => {
        closing.current = false;
    }, [openId]);

    const at = useCallback((id: number) => `${storyPageHref(storyId)}?${CHARACTER_PARAM}=${id}`, [storyId]);
    const open = useCallback((id: number) => window.history.pushState({ [OPENED_HERE]: true }, '', at(id)), [at]);
    const turn = useCallback(
        (id: number) => {
            const here = Boolean((window.history.state as Record<string, unknown> | null)?.[OPENED_HERE]);
            window.history.replaceState({ [OPENED_HERE]: here }, '', at(id));
        },
        [at],
    );
    const close = useCallback(() => {
        if (closing.current) return;
        closing.current = true;
        if ((window.history.state as Record<string, unknown> | null)?.[OPENED_HERE]) window.history.back();
        else window.history.replaceState(null, '', storyPageHref(storyId));
    }, [storyId]);
    return { openId, open, turn, close };
}

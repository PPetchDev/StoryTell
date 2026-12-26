'use client';

import Link from 'next/link';
import { CSSProperties, useEffect, useId, useState, useSyncExternalStore } from 'react';

import { bondsLine, metOnly } from '@/components/chat/dashboard';
import { NotMetYet } from '@/components/chat/not-met-yet';
import { InkLine } from '@/components/ink/ink';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { apiFetch } from '@/lib/api';
import { Cast, characterColour, Portraits } from '@/lib/character-colour';
import { Chat, ChatDashboard, latestReply, shownCast } from '@/lib/chat';

/** Wide enough for the Chat column and the panel side by side, beside the rail. */
const WIDE = '(min-width: 80rem)';

function subscribe(onChange: () => void): () => void {
    const query = window.matchMedia(WIDE);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
}

/** Whether the window is wide enough for the panel; false on the server and on a phone. */
function useWide(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => window.matchMedia(WIDE).matches,
        () => false,
    );
}

const H3 = 'mt-0 mb-0.5 text-note font-semibold text-muted';

/**
 * The Dashboard at a glance, in the room right of the Chat on a wide screen (docs/ui-audit-2026-11-13.md,
 * Low, Desktop): where the story is and how each Character feels, one line each, read again after
 * every reply and once its Bond update is done. The full Dashboard is a tap away. A phone never
 * reads it; the Memory drawer, docked on that side, takes its place while open.
 */
export function ChatGlance({ chat, cast, portraits, onKeepPlace }: { chat: Chat; cast: Cast; portraits: Portraits; onKeepPlace(): void }) {
    const wide = useWide();
    const headingId = useId();
    const sceneId = useId();
    const feelingsId = useId();
    const [dashboard, setDashboard] = useState<ChatDashboard | null>(null);
    const reply = latestReply(chat);
    const updating = reply?.judge?.status === 'pending';
    // What changes when the Dashboard may have: a new Message, the reply's update finishing, a new Scene.
    const revision = `${chat.messages.length}:${reply?.id ?? 0}:${reply?.judge?.status ?? ''}:${chat.currentScene?.id ?? 0}`;

    useEffect(() => {
        if (!wide) return;
        let cancelled = false;
        apiFetch<ChatDashboard>(`/stories/${chat.storyId}/chats/${chat.id}/dashboard`).then(
            (next) => !cancelled && setDashboard(next),
            // The panel keeps what it showed; the Dashboard itself says what failed.
            () => {},
        );
        return () => {
            cancelled = true;
        };
    }, [wide, chat.storyId, chat.id, revision]);

    if (!wide) return null;
    return (
        <aside
            className="chat-glance fixed inset-y-0 right-0 ink-rail hidden w-[18rem] min-[80rem]:block"
            aria-labelledby={headingId}
        >
            {/* Its left edge, which stays while the panel scrolls. */}
            <InkLine from={['3px', '0px']} to={['3px', '100dvh']} style={{ '--dx': '0px' } as CSSProperties} />
            <div className="h-full overflow-y-auto overscroll-contain pt-[22px] pr-5 pb-8 pl-6">
            <h2 id={headingId} className="mt-0 mb-3 font-title text-[1.375rem] leading-[1.2]">
                At a glance
            </h2>
            {!dashboard ? (
                <p className="m-0 text-sm text-muted">Loading…</p>
            ) : (
                <>
                    <section className="mb-[18px]" aria-labelledby={sceneId}>
                        <h3 id={sceneId} className={H3}>
                            Where the story is
                        </h3>
                        <p className="m-0 font-semibold [overflow-wrap:anywhere]">{dashboard.scene.current ? dashboard.scene.current.name : 'Free play'}</p>
                        {/* The Place and the Weather (.scratch/info-box/spec.md), from the Chat itself, once the story has them. */}
                        {(chat.place || chat.weather) && (
                            <p className="m-0 text-note text-muted [overflow-wrap:anywhere]">{[chat.place, chat.weather].filter(Boolean).join(' · ')}</p>
                        )}
                    </section>
                    <section className="mb-3.5" aria-labelledby={feelingsId}>
                        <h3 id={feelingsId} className={H3}>
                            How the Characters feel
                        </h3>
                        {updating && <p className="mt-0 mb-2 text-sm text-muted">Updating after the last reply…</p>}
                        <ul className="m-0 list-none divide-y-[1.5px] divide-line p-0">
                            {metOnly(dashboard.characters, shownCast(chat, dashboard.characters).unmetIds).map((character) => (
                                <li key={character.id} className="flex min-h-14 items-center gap-3.5 py-[5px]">
                                    <CharacterPortrait
                                        name={character.name}
                                        colour={characterColour(character.id, cast)}
                                        portrait={portraits[character.id]}
                                        className="size-10 flex-none text-base"
                                        ring
                                    />
                                    <span className="grid min-w-0">
                                        <strong className="leading-[1.3] font-semibold [overflow-wrap:anywhere]">{character.name}</strong>
                                        <span className="text-md leading-[1.35] text-muted [overflow-wrap:anywhere]">{bondsLine(character)}</span>
                                        {chat.outfits.some((entry) => entry.characterId === character.id) && (
                                            <span className="text-sm text-muted [overflow-wrap:anywhere]">
                                                Wearing: {chat.outfits.find((entry) => entry.characterId === character.id)!.outfit}
                                            </span>
                                        )}
                                    </span>
                                </li>
                            ))}
                            {shownCast(chat, dashboard.characters).unmet && <NotMetYet as="li" />}
                        </ul>
                    </section>
                    <Link href={`/stories/${chat.storyId}/chats/${chat.id}/dashboard`} className="button button-quiet w-full" onClick={onKeepPlace}>
                        How they feel
                    </Link>
                </>
            )}
            </div>
        </aside>
    );
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CSSProperties, ReactNode } from 'react';

import { InkLine } from '@/components/ink/ink';
import { useCreditMark } from '@/components/low-credit';

const icon = (children: ReactNode, fill = false) => (
    <svg
        viewBox="0 0 24 24"
        width="26"
        height="26"
        aria-hidden="true"
        fill={fill ? 'currentColor' : 'none'}
        stroke={fill ? 'none' : 'currentColor'}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        {children}
    </svg>
);

const LINKS = [
    {
        href: '/',
        label: 'Play',
        icon: icon(<path d="M8 5.5v13l10.5-6.5z" strokeWidth="1.8" stroke="currentColor" />, true),
    },
    {
        href: '/make',
        label: 'Make',
        icon: icon(<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" />),
    },
    {
        href: '/me',
        label: 'Me',
        icon: icon(
            <>
                <circle cx="12" cy="8" r="3.5" />
                <path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" />
            </>,
        ),
    },
];

const NAV =
    'fixed inset-x-0 bottom-0 z-nav ink-bar ink-rail h-[calc(var(--bar-height)+env(safe-area-inset-bottom))] pt-[11px] pb-[calc(3px+env(safe-area-inset-bottom))] lg:top-0 lg:right-auto lg:h-auto lg:w-(--rail-width) lg:pt-[max(1.625rem,env(safe-area-inset-top))] lg:pb-5';

/** Credit is low: a dot at the icon's upper right, with a ring of what is under it. */
const MARK = 'absolute top-[5px] left-[calc(50%+7px)] size-[13px] rounded-full border-[2.5px] lg:top-2.5';

/**
 * Each tab: an icon over its label. Pressed, it lights up at once (audit M1); the current one stands
 * on a yellow plate, with dark ink.
 */
const LINK = 'flex h-full flex-1 justify-center rounded-md text-md no-underline [-webkit-tap-highlight-color:transparent] focus-ring-inset lg:h-[4.5rem] lg:flex-none';
const TAB = 'relative flex w-[6.0625rem] max-w-full flex-col items-center justify-center gap-0.5 rounded-lg lg:w-[5.8125rem]';
const TAB_REST = 'font-medium text-muted hover:text-text active:bg-surface-raised active:text-text';

/**
 * The Chat screen is the one route without the bar on a phone: it gives the story the whole
 * screen. On a wide screen the side rail stays, since it takes no height from the story.
 */
const CHAT_SCREEN = /^\/stories\/[^/]+\/chats\/[^/]+\/?$/;

/** Whether `pathname` is a Chat screen, the route that gives the story the whole phone screen. */
export function isChatScreen(pathname: string): boolean {
    return CHAT_SCREEN.test(pathname);
}

/**
 * A Chat's Dashboard reads as part of its Chat, so it goes without the bar on a phone too, its
 * way back the button at its top (audit Low, Dashboard).
 */
const CHAT_DASHBOARD = /^\/stories\/[^/]+\/chats\/[^/]+\/dashboard\/?$/;

/** A Chat's Book (.scratch/chat-novel/spec.md) is read like its Chat: the whole screen, its way back at its top. */
const CHAT_BOOK = /^\/stories\/[^/]+\/chats\/[^/]+\/book\/?$/;

/** The Story page (CONTEXT.md): its own buttons stand where the bar would. */
export const STORY_PAGE = /^\/stories\/[^/]+\/about\/?$/;

/** Whether the phone's bottom bar is left off `pathname`: the Chat screen, its Dashboard and its Book, and the Story page. */
export function hidesBottomNav(pathname: string): boolean {
    return CHAT_SCREEN.test(pathname) || CHAT_DASHBOARD.test(pathname) || CHAT_BOOK.test(pathname) || STORY_PAGE.test(pathname);
}

/** A Story's own Gallery counts as Play, like the Gallery. */
const STORY_GALLERY = /^\/stories\/[^/]+\/gallery\/?$/;
const STORY_PLAY = /^\/stories\/[^/]+\/(about|chats|new-chat)(\/|$)/;
/** The Story editor itself: /stories/1, any tab (the tab is a query). */
const STORY_EDITOR = /^\/stories\/[^/]+\/?$/;

/**
 * Which tab is lit (.scratch brief home-make-me, section 2): Play is Home, the Galleries, and
 * everything of a Chat; Make is the Make page and the Story editor; Me is its page, Personas,
 * Usage and Settings.
 */
function isCurrent(href: string, pathname: string): boolean {
    if (href === '/') return pathname === '/' || pathname === '/gallery' || STORY_GALLERY.test(pathname) || STORY_PLAY.test(pathname);
    if (href === '/make') return pathname === '/make' || STORY_EDITOR.test(pathname);
    return ['/me', '/personas', '/usage', '/settings'].some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/** A painted Room is a picture over the whole phone. Only its own page knows it is one, so it says so in the page. */
const UNDER_PAINTED_ROOM = 'max-lg:[html:has([data-painted-room])_&]:hidden';

/**
 * The main nav (spec story 46): Play, Make and Me, each an icon and a label. On a phone it is a fixed bottom bar, left off the Chat screen, and a spacer of its
 * height ends the page so nothing scrolls out of reach behind it. From 1024px wide it is a side
 * rail on the left of every page, the Chat included (spec: "Desktop layout").
 */
export function BottomNav() {
    const pathname = usePathname();
    const onChat = hidesBottomNav(pathname);
    const credit = useCreditMark();

    return (
        <>
            {!onChat && <div className={`h-[calc(var(--bar-height)+env(safe-area-inset-bottom))] lg:hidden ${UNDER_PAINTED_ROOM}`} aria-hidden="true" />}
            {/* The Story page's own foot, which says how high it is (story-foot.tsx). */}
            {STORY_PAGE.test(pathname) && <div className="h-(--page-foot) lg:hidden" aria-hidden="true" />}
            <nav className={onChat ? `${NAV} max-lg:hidden` : `${NAV} ${UNDER_PAINTED_ROOM}`} aria-label="Main">
                <div className="mx-auto flex h-full max-w-[40rem] lg:h-auto lg:max-w-none lg:flex-col lg:gap-3.5">
                    {LINKS.map((link) => (
                        <Link
                            key={link.href}
                            href={link.href}
                            className={LINK}
                            aria-current={isCurrent(link.href, pathname) ? 'page' : undefined}
                            aria-label={link.href === '/me' && credit ? `${link.label}, ${credit}` : undefined}
                        >
                            <span className={`${TAB} ${isCurrent(link.href, pathname) ? 'ink-plate font-semibold' : TAB_REST}`}>
                                {link.icon}
                                <span className="leading-tight">{link.label}</span>
                                {link.href === '/me' && credit && (
                                    <span aria-hidden="true" data-credit-mark="" className={`${MARK} ${isCurrent(link.href, pathname) ? 'border-accent-fill bg-mark-on-accent' : 'border-bar bg-warning'}`} />
                                )}
                            </span>
                        </Link>
                    ))}
                </div>
                {/* The rail's right edge. */}
                <InkLine from={['100%', '0px']} to={['100%', '100dvh']} className="max-lg:hidden" style={{ '--dx': '0px' } as CSSProperties} />
            </nav>
        </>
    );
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode } from 'react';


const icon = (children: ReactNode, fill = false) => (
    <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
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
        // An outline triangle, like the other tabs' strokes.
        icon: icon(<path d="M8 5.5v13l10.5-6.5z" />),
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

/** The bar's height on a phone; the spacer at the end of the page matches it. */
const BAR = 'min-h-14';

const NAV =
    'fixed inset-x-0 bottom-0 z-nav border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:top-0 lg:right-auto lg:w-(--rail-width) lg:border-t-0 lg:border-r lg:px-2.5 lg:pt-[max(1.25rem,env(safe-area-inset-top))] lg:pb-5';

/**
 * Each tab: an icon over its label. Pressed, it darkens at once (audit M1); the current one is in
 * the text colour with an accent icon, and on the rail it sits on the accent tint.
 */
const LINK = [
    `flex flex-1 ${BAR} flex-col items-center justify-center gap-0.5 text-xs font-semibold text-muted no-underline`,
    '[-webkit-tap-highlight-color:transparent] focus-ring-inset rounded-md active:bg-surface-raised',
    'aria-[current=page]:text-text [&[aria-current=page]_svg]:text-accent',
    'lg:min-h-[4.25rem] lg:flex-none lg:gap-1 lg:rounded-xl lg:hover:bg-surface lg:hover:text-text lg:aria-[current=page]:bg-accent-soft',
].join(' ');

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

/**
 * The main nav (spec story 46): Play, Make and Me, each an icon and a label. On a phone it is a fixed bottom bar, left off the Chat screen, and a spacer of its
 * height ends the page so nothing scrolls out of reach behind it. From 1024px wide it is a side
 * rail on the left of every page, the Chat included (spec: "Desktop layout").
 */
export function BottomNav() {
    const pathname = usePathname();
    const onChat = hidesBottomNav(pathname);

    return (
        <>
            {!onChat && <div className="h-[calc(3.5rem+1px+env(safe-area-inset-bottom))] lg:hidden" aria-hidden="true" />}
            {/* The Story page's own foot, which says how high it is (story-foot.tsx). */}
            {STORY_PAGE.test(pathname) && <div className="h-(--page-foot) lg:hidden" aria-hidden="true" />}
            <nav className={onChat ? `${NAV} max-lg:hidden` : NAV} aria-label="Main">
                <div className="mx-auto flex max-w-[40rem] lg:max-w-none lg:flex-col lg:gap-1.5">
                    {LINKS.map((link) => (
                        <Link
                            key={link.href}
                            href={link.href}
                            className={LINK}
                            aria-current={isCurrent(link.href, pathname) ? 'page' : undefined}
                        >
                            {link.icon}
                            <span>{link.label}</span>
                        </Link>
                    ))}
                </div>
            </nav>
        </>
    );
}

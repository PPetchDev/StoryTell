'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { hidesBottomNav, isChatScreen, STORY_PAGE } from '@/components/bottom-nav/bottom-nav';
import { CloseIcon } from '@/components/icons';
import { apiFetch } from '@/lib/api';
import { allowanceUsedUpText, CreditPool, UsageResponse, usd } from '@/lib/types';

/** How old the usage read may get before a navigation reads it again. */
const FRESH_MS = 5 * 60_000;
/** This session's "Hide": the pools it hid, so a pool that runs low later still shows. */
const HIDDEN_KEY = 'storytell.lowCreditHidden';

// One read for the whole app, not one per page (audit M3).
let lastRead: { usage: UsageResponse | undefined; at: number } | undefined;

function readHidden(): string {
    try {
        return sessionStorage.getItem(HIDDEN_KEY) ?? '';
    } catch {
        return '';
    }
}

interface LowCredit {
    /**
     * One per low pool: "Text credit is low: $1.00 of $8.00 left." or, at or below zero, "Text
     * credit is used up." (docs/ui-audit-2026-11-17.md, H2: it read "$-0.01 of $5.85 left").
     */
    lines: { pool: CreditPool; text: string; usedUp: boolean; allowance?: boolean }[];
    showing: boolean;
    hide(): void;
}

/**
 * The pools at or below their low-credit threshold (spec: "Usage view ... the app shows a
 * warning"). Usage is read once and again only after a few minutes, so moving between pages
 * neither refetches it nor reads it out again; nothing shows when usage can't be read: the
 * can't-connect screen covers an unreachable API, and a provider error belongs on the Usage page.
 */
function useLowCredit(): LowCredit {
    const pathname = usePathname();
    const [usage, setUsage] = useState<UsageResponse | undefined>(lastRead?.usage);
    const [hidden, setHidden] = useState('');

    useEffect(() => setHidden(readHidden()), []);

    useEffect(() => {
        if (lastRead && Date.now() - lastRead.at < FRESH_MS) return;
        let cancelled = false;
        const keep = (read: UsageResponse | undefined) => {
            lastRead = { usage: read, at: Date.now() };
            if (!cancelled) setUsage(read);
        };
        apiFetch<UsageResponse>('/usage').then(keep, () => keep(undefined));
        return () => {
            cancelled = true;
        };
    }, [pathname]);

    const low = usage ? (Object.keys(usage.pools) as CreditPool[]).filter((pool) => usage.pools[pool].lowCredit) : [];
    // .scratch/nanogpt-provider/spec.md: text has left a used-up Weekly allowance for a host that costs credit.
    const allowance = usage?.pools.text.weeklyAllowance;
    const allowanceOut = allowance?.usedUp ? allowance : null;
    const lowKey = [...low, ...(allowanceOut ? [`allowance:${allowanceOut.resetAt}`] : [])].join(',');

    const hide = () => {
        setHidden(lowKey);
        try {
            sessionStorage.setItem(HIDDEN_KEY, lowKey);
        } catch {
            // Hidden for this page only.
        }
    };

    const lines: LowCredit['lines'] = low.map((pool) => {
        const { remainingUsd, capUsd } = usage!.pools[pool];
        const usedUp = remainingUsd !== null && remainingUsd <= 0;
        // Says the effect, and the Usage link beside it is the next step (brief home-make-me, section 11).
        const name = pool === 'text' ? 'Text' : 'Picture and voice';
        const text =
            pool === 'text' && usedUp
                ? 'Text credit is used up, so you can read but not send.'
                : usedUp
                  ? `${name} credit is used up.`
                  : `${name} credit is low: ${usd(remainingUsd ?? 0)} of ${usd(capUsd)} left.`;
        return { pool, text, usedUp };
    });

    // Not "used up" in the composer's sense: text still plays, on credit, so the Chat shows it too.
    if (allowanceOut) lines.unshift({ pool: 'text', text: allowanceUsedUpText(allowanceOut, usage!.pools.text.host), usedUp: false, allowance: true });

    return { lines, showing: lines.length > 0 && hidden !== lowKey, hide };
}

/** Above the bottom nav on a phone; at the foot of the window beside the rail. */
const STICK = [
    'sticky bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] z-sticky',
    'lg:bottom-4',
].join(' ');

/** At the foot of the window where the phone has no bar (a Chat's Dashboard). */
const STICK_NO_BAR = 'sticky bottom-[calc(1rem+env(safe-area-inset-bottom))] z-sticky';

/** On the Story page it waits at the end of the page: stuck to the window it lay over the cast. Home and the Chat say it too. */
const AT_THE_END = 'max-lg:pb-4';

/** One thin line: the warning, a Usage link where it isn't the Usage page, and a close button, each 44px tall. */
function CreditLine({ text, onUsagePage, hide }: { text: string; onUsagePage: boolean; hide(): void }) {
    return (
        <p className="m-0 flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-banner-line bg-banner-surface pl-3 text-sm shadow-lg shadow-shadow-soft">
            {/* However many lines it takes, never cut: cut, the amount never showed on a phone (docs/ui-audit-2026-11-21.md, M2). */}
            <strong className="min-w-0 flex-1 py-1 leading-snug font-semibold [overflow-wrap:anywhere]">{text}</strong>
            {!onUsagePage && (
                <Link href="/usage" className="flex min-h-11 flex-none items-center px-1 text-text whitespace-nowrap">
                    See usage
                </Link>
            )}
            <button type="button" className="grid size-11 flex-none place-items-center" aria-label="Hide the credit warning" onClick={hide}>
                <CloseIcon size={18} />
            </button>
        </p>
    );
}

/**
 * Shown on every page but the Chat screen and the Usage page (which says it in full) while a
 * credit pool is low. It arrives after the page, so it never goes above it: it comes last in the
 * page and sticks to the foot of the window. It is one 44px line (docs/ui-audit-2026-11-17.md,
 * H2: the block it was covered about 150px of a 780px phone). The Chat screen shows
 * `ChatCreditBand` instead, in its composer.
 */
export function LowCreditBanner() {
    const pathname = usePathname();
    const { lines, showing, hide } = useLowCredit();
    const onPage = showing && !isChatScreen(pathname) && pathname !== '/usage';

    // The status region is always there, so what appears in it is read out once.
    return (
        <div role="status" className={STORY_PAGE.test(pathname) ? AT_THE_END : hidesBottomNav(pathname) ? STICK_NO_BAR : STICK}>
            {onPage && (
                <div className="mt-4">
                    <CreditLine text={lines.map((line) => line.text).join(' ')} onUsagePage={false} hide={hide} />
                </div>
            )}
        </div>
    );
}

/** The text pool's blocker, word for word as `useLowCredit` says it. */
const TEXT_OUT = 'Text credit is used up, so you can read but not send.';

/** A word button in the credit band: 44px tall. */
const BAND_BUTTON = 'flex min-h-11 flex-none items-center px-2 font-semibold text-text whitespace-nowrap';

/**
 * The Chat screen's one credit band (brief 2026-12-08-chat, section 7), in the composer's notice
 * slot: nothing lies over the story. Text credit used up comes first and is a blocker, so it has no
 * Hide; a low or used-up picture and voice pool can be hidden for the session; a used-up Weekly
 * allowance shows See usage only. Two at once share the band, and Hide shows only when every line
 * may be hidden. `textOut` is the Chat's own word that sending is blocked.
 */
export function ChatCreditBand({ textOut }: { textOut: boolean }) {
    const { lines, showing, hide } = useLowCredit();
    const out = textOut || lines.some((line) => line.pool === 'text' && line.usedUp);
    const others = showing ? lines.filter((line) => !(line.pool === 'text' && line.usedUp)) : [];
    const shown = [...(out ? [{ text: TEXT_OUT, hideable: false }] : []), ...others.map((line) => ({ text: line.text, hideable: !line.allowance }))];
    if (shown.length === 0) return null;
    const canHide = shown.every((line) => line.hideable);
    return (
        <div className="mb-1 flex min-h-11 min-w-0 items-start gap-1 rounded-md border border-banner-line bg-banner-surface pl-3 text-sm" data-band="credit">
            {/* However many lines it takes, never cut. */}
            <p className="m-0 min-w-0 flex-1 py-2.5 leading-snug font-semibold [overflow-wrap:anywhere]">
                {shown.map((line) => (
                    <span key={line.text} className="block">
                        {line.text}
                    </span>
                ))}
            </p>
            <Link href="/usage" className={BAND_BUTTON}>
                See usage
            </Link>
            {canHide && (
                <button type="button" className={`bare-button ${BAND_BUTTON} cursor-pointer pr-3 focus-ring-inset`} aria-label="Hide the credit warning" onClick={hide}>
                    Hide
                </button>
            )}
        </div>
    );
}

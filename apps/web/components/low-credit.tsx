'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';

import { apiFetch } from '@/lib/api';
import { allowanceUsedUpText, CreditPool, UsageResponse, usd } from '@/lib/types';

/** How old the usage read may get before a navigation reads it again. */
const FRESH_MS = 5 * 60_000;
/** This session's "Hide": the pools it hid, so a pool that runs low later still shows. */
const HIDDEN_KEY = 'storytell.lowCreditHidden';

/*
 * One read for the whole app, not one per page (audit M3), shared by everything that shows it: the mark on
 * Me, the composer's band, the Snapshot sheet. Nothing shows when usage can't be read: the can't-connect
 * screen covers an unreachable API, and a provider error belongs on the Usage page.
 */
interface Known {
    usage: UsageResponse | undefined;
    hidden: string;
}
const NOTHING: Known = { usage: undefined, hidden: '' };
let known = NOTHING;
let readAt = Number.NEGATIVE_INFINITY;
let reading = false;
let hiddenRead = false;
const watchers = new Set<() => void>();

function know(next: Partial<Known>) {
    known = { ...known, ...next };
    for (const tell of watchers) tell();
}

function subscribe(tell: () => void) {
    watchers.add(tell);
    return () => void watchers.delete(tell);
}

function readIfOld() {
    if (!hiddenRead) {
        hiddenRead = true;
        try {
            know({ hidden: sessionStorage.getItem(HIDDEN_KEY) ?? '' });
        } catch {
            // Nothing is hidden.
        }
    }
    if (reading || Date.now() - readAt < FRESH_MS) return;
    reading = true;
    const keep = (usage: UsageResponse | undefined) => {
        reading = false;
        readAt = Date.now();
        know({ usage });
    };
    apiFetch<UsageResponse>('/usage').then(keep, () => keep(undefined));
}

/** What text credit that has run out does to the Chat. */
const TEXT_OUT = 'Text credit is used up, so you can read but not send.';

interface CreditLine {
    pool: CreditPool;
    text: string;
    usedUp: boolean;
    /** The Weekly allowance is used up: text still plays, on credit. */
    allowance?: boolean;
}

/**
 * The pools at or below their low-credit threshold (spec: "Usage view ... the app shows a warning"), each as
 * a line: "Text credit is low: $1.00 of $8.00 left." or, at or below zero, "Text credit is used up."
 * (docs/ui-audit-2026-11-17.md, H2: it read "$-0.01 of $5.85 left"). Usage is read once and again only
 * after a few minutes, so moving between pages neither refetches it nor reads it out again.
 */
export function useLowCredit(): { lines: CreditLine[]; showing: boolean; hide(): void } {
    const pathname = usePathname();
    const { usage, hidden } = useSyncExternalStore(
        subscribe,
        () => known,
        () => NOTHING,
    );
    useEffect(readIfOld, [pathname]);

    const low = usage ? (Object.keys(usage.pools) as CreditPool[]).filter((pool) => usage.pools[pool].lowCredit) : [];
    // .scratch/nanogpt-provider/spec.md: text has left a used-up Weekly allowance for a host that costs credit.
    const allowance = usage?.pools.text.weeklyAllowance;
    const allowanceOut = allowance?.usedUp ? allowance : null;
    const lowKey = [...low, ...(allowanceOut ? [`allowance:${allowanceOut.resetAt}`] : [])].join(',');

    const lines = low.map((pool): CreditLine => {
        const { remainingUsd, capUsd } = usage!.pools[pool];
        const usedUp = remainingUsd !== null && remainingUsd <= 0;
        // Says the effect, and the Usage link beside it is the next step (brief home-make-me, section 11).
        const name = pool === 'text' ? 'Text' : 'Picture and voice';
        const text = pool === 'text' && usedUp ? TEXT_OUT : usedUp ? `${name} credit is used up.` : `${name} credit is low: ${usd(remainingUsd ?? 0)} of ${usd(capUsd)} left.`;
        return { pool, text, usedUp };
    });
    // Not "used up" in the composer's sense: text still plays, on credit.
    if (allowanceOut) lines.unshift({ pool: 'text', text: allowanceUsedUpText(allowanceOut, usage!.pools.text.host), usedUp: false, allowance: true });

    const hide = () => {
        know({ hidden: lowKey });
        try {
            sessionStorage.setItem(HIDDEN_KEY, lowKey);
        } catch {
            // Hidden until the app is closed.
        }
    };
    return { lines, showing: lines.length > 0 && hidden !== lowKey, hide };
}

/** What Me says of itself while a pool is low; null while none is. Hiding a band does not take it away. */
export function useCreditMark(): string | null {
    const { lines } = useLowCredit();
    if (lines.length === 0) return null;
    return lines.some((line) => line.usedUp) ? 'credit is used up' : 'credit is low';
}

/** A word button in the credit band: 44px tall. */
const BAND_BUTTON = 'flex min-h-11 flex-none items-center px-2 font-semibold text-text whitespace-nowrap underline underline-offset-3';

/** The warning, a way to the Usage page, and Hide where it may be hidden. However many lines it takes, never cut. */
function Band({ lines, onHide, className = '' }: { lines: readonly string[]; onHide?(): void; className?: string }) {
    return (
        <div className={`flex min-h-11 min-w-0 items-start gap-1 rounded-[10px] border-[1.5px] border-warning-line bg-warning-surface pr-1 pl-[13px] text-md ${className}`} data-band="credit">
            <p className="m-0 min-w-0 flex-1 py-[11px] leading-[1.35] font-medium text-text [overflow-wrap:anywhere]">
                {lines.map((line) => (
                    <span key={line} className="block">
                        {line}
                    </span>
                ))}
            </p>
            <Link href="/usage" className={BAND_BUTTON}>
                See usage
            </Link>
            {onHide && (
                <button type="button" className={`bare-button ${BAND_BUTTON} cursor-pointer focus-ring-inset`} aria-label="Hide the credit warning" onClick={onHide}>
                    Hide
                </button>
            )}
        </div>
    );
}

/**
 * The composer's credit band, for the credit a reply is paid with (brief 2026-12-26-ink-step-2-chat, section
 * 8): nothing lies over the story. Text credit used up comes first and is a blocker, so it has no Hide;
 * a used-up Weekly allowance shows See usage only. Picture and voice credit is said where it is spent
 * (PictureCreditBand). `textOut` is the Chat's own word that sending is blocked.
 */
export function ChatCreditBand({ textOut }: { textOut: boolean }) {
    const { lines, showing, hide } = useLowCredit();
    const text = lines.filter((line) => line.pool === 'text');
    const out = textOut || text.some((line) => line.usedUp);
    const others = showing ? text.filter((line) => !line.usedUp) : [];
    const shown = [...(out ? [TEXT_OUT] : []), ...others.map((line) => line.text)];
    if (shown.length === 0) return null;
    return <Band lines={shown} onHide={!out && others.every((line) => !line.allowance) ? hide : undefined} className="mb-2" />;
}

/** "Picture and voice credit is low: $1.00 of $8.00 left."; null while it is fine, and once it is used up. */
export function usePictureCreditLow(): string | null {
    return useLowCredit().lines.find((line) => line.pool === 'image' && !line.usedUp)?.text ?? null;
}

/**
 * Where picture and voice credit is about to be spent: that it is low. Used up, what spends it says so
 * itself, unless it says so only once it is tapped: then `usedUpToo`. `hides`: with Hide, for the session.
 */
export function PictureCreditBand({ className, usedUpToo = false, hides = false }: { className?: string; usedUpToo?: boolean; hides?: boolean }) {
    const { lines, showing, hide } = useLowCredit();
    const line = lines.find((one) => one.pool === 'image' && (usedUpToo || !one.usedUp));
    if (!line || (hides && !showing)) return null;
    return <Band lines={[line.text]} onHide={hides ? hide : undefined} className={className} />;
}

/**
 * Where a Story is made or a Chat begun: text credit that is low, with Hide, or used up, without (ticket 04,
 * point 3). A used-up Weekly allowance, on which text still plays, is said in the Chat and on Me.
 */
export function TextCreditBand({ className }: { className?: string }) {
    const { lines, showing, hide } = useLowCredit();
    const line = lines.find((one) => one.pool === 'text' && !one.allowance);
    if (!line || (!line.usedUp && !showing)) return null;
    return <Band lines={[line.text]} onHide={line.usedUp ? undefined : hide} className={className} />;
}

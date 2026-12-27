'use client';

import { usePathname } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { ApiError, apiFetch, ApiUnreachableError } from '@/lib/api';
import { connectionState, countQuery, noteFailure, noteLost, onBack, serverConnectionState, watchConnection, whenBack } from '@/lib/connection';
import { watchPictures } from '@/lib/lost-pictures';
import { CantConnect } from './cant-connect';
import { ConnectionNotice } from './connection-notice';

interface ConnectionContextValue {
    /** What the user did was lost on the way and is not sent again: the notice says so. The page stays. */
    reportUnreachable(): void;
    /**
     * After an add or a removal whose answer was lost: once the API answers, `read` shows on the page what is
     * stored, and the notice says so. Nobody is told to do it again before that.
     */
    showStored(read: () => Promise<unknown>): Promise<void>;
    /**
     * Keeps an authoring edit that couldn't reach the API (autosave only, never a Chat message), and
     * sends it once the API answers again. A later edit with the same key replaces it. Kept in this
     * tab's memory only: closing the tab drops it. `send` settles once it is saved, refused or kept again.
     */
    keepUnsent(key: string, send: () => Promise<unknown>): void;
    /** Lets a kept edit go: a newer one of the same field takes its place. */
    dropUnsent(key: string): void;
    /** Settles once the kept edits being sent now are through, so a newer write lands after them. */
    keptSent(): Promise<void>;
    /** Why a kept edit was refused, when the field it was made in is no longer there to say it. */
    refuseUnsent(reason: string): void;
}

const ConnectionContext = createContext<ConnectionContextValue>({
    reportUnreachable() {},
    showStored: () => Promise.resolve(),
    keepUnsent() {},
    dropUnsent() {},
    keptSent: () => Promise.resolve(),
    refuseUnsent() {},
});

export function useConnectionState() {
    return useSyncExternalStore(watchConnection, connectionState, serverConnectionState);
}

/**
 * What the page shows while the API can't be reached (.scratch/connection/issues/01-a-lost-request.md):
 * itself, with a small notice over it that goes by itself. Only a page that has nothing to show yet
 * gives way to the "can't connect" screen; it stays mounted under it, its reads waiting, and comes back
 * as they answer. Authoring edits that failed on the way down are sent then (audit H1: typed text is
 * never lost to an outage). Nothing else is replayed, and Chat messages never are (spec: "PWA").
 */
export function ConnectionBoundary({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const { down, lost, loading, ready } = useConnectionState();
    const unsent = useRef(new Map<string, () => Promise<unknown>>());
    const [waiting, setWaiting] = useState(0);
    /** Why an edit kept through the outage was refused once the API was back. */
    const [refused, setRefused] = useState<string | null>(null);
    const sending = useRef<Promise<void> | null>(null);

    // The page this path had once: from then on it is never taken away.
    const [shown, setShown] = useState<string | null>(null);
    useEffect(() => {
        // As it is now: the page's own queries counted themselves just before this ran.
        const now = connectionState();
        if (now.ready > 0 || (now.loading === 0 && !now.down)) setShown(pathname);
    }, [pathname, down, loading, ready]);
    const nothingYet = down && loading > 0 && ready === 0 && shown !== pathname;

    /** Sends the kept edits in order; one that finds the API gone again is kept again, and ends it. */
    const sendKept = useCallback(() => {
        sending.current ??= (async () => {
            for (const [key, send] of [...unsent.current]) {
                if (unsent.current.get(key) !== send) continue;
                unsent.current.delete(key);
                await send();
                setWaiting(unsent.current.size);
                if (unsent.current.has(key)) break;
            }
        })().finally(() => {
            sending.current = null;
        });
    }, []);
    useEffect(() => onBack(sendKept), [sendKept]);
    useEffect(watchPictures, []);

    // A link that needs the network loads the page afresh when there is none, and the kept edits would go with it.
    useEffect(() => {
        if (waiting === 0) return;
        const ask = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', ask);
        return () => window.removeEventListener('beforeunload', ask);
    }, [waiting]);

    const value = useMemo<ConnectionContextValue>(
        () => ({
            reportUnreachable: () => noteLost(),
            async showStored(read) {
                await whenBack();
                try {
                    await read();
                    noteLost('shown');
                } catch {
                    noteLost();
                }
            },
            keepUnsent(key, send) {
                // Moved to the end, so the edits go in the order they were last made.
                unsent.current.delete(key);
                unsent.current.set(key, send);
                setWaiting(unsent.current.size);
                noteFailure();
            },
            dropUnsent(key) {
                if (unsent.current.delete(key)) setWaiting(unsent.current.size);
            },
            keptSent: () => sending.current ?? Promise.resolve(),
            refuseUnsent: setRefused,
        }),
        [],
    );

    return (
        <ConnectionContext.Provider value={value}>
            {nothingYet && <CantConnect />}
            <div className="page" style={nothingYet ? { display: 'none' } : undefined}>
                {refused !== null && (
                    <div className="banner flex flex-wrap items-start gap-x-3" role="alert">
                        <p className="m-0 min-w-0 flex-1">An edit made as the connection dropped couldn&apos;t be saved: {refused}</p>
                        <button type="button" className="button button-quiet button-small" onClick={() => setRefused(null)}>
                            Hide
                        </button>
                    </div>
                )}
                {children}
            </div>
            <ConnectionNotice down={down && !nothingYet} lost={lost} waiting={waiting} />
        </ConnectionContext.Provider>
    );
}

/** For components that call the API themselves: say that what the user did was lost on the way. */
export function useConnection(): ConnectionContextValue {
    return useContext(ConnectionContext);
}

export type QueryState<T> =
    | { status: 'loading' }
    | { status: 'ready'; data: T }
    | { status: 'error'; error: ApiError };

/** A query's state, and `retry`, which loads it again from scratch (audit M9). */
export type QueryResult<T> = QueryState<T> & { retry(): void };

/** Tells the boundary that this part of the page has nothing to show yet, or has. */
export function useCountedQuery(status: 'loading' | 'ready' | 'error'): void {
    useEffect(() => (status === 'error' ? undefined : countQuery(status)), [status]);
}

/** Said when a read never gets through although the API answers. */
const NOT_READ = "It couldn't be read from Storytell just now.";

/**
 * Loads `path` on mount, and again on `retry()`. While the API is out of reach it stays loading, and
 * the "can't connect" screen shows if the page has nothing else yet. Show the states with the shared Loading and ErrorState (components/query-state):
 * `{query.status === 'error' && <ErrorState error={query.error} onRetry={query.retry} />}`.
 */
export function useApiQuery<T>(path: string): QueryResult<T> {
    const [state, setState] = useState<QueryState<T>>({ status: 'loading' });
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => {
        setState({ status: 'loading' });
        setAttempt((count) => count + 1);
    }, []);

    useEffect(() => {
        let cancelled = false;
        apiFetch<T>(path).then(
            (data) => !cancelled && setState({ status: 'ready', data }),
            (error: unknown) => {
                if (cancelled) return;
                if (error instanceof ApiUnreachableError) setState({ status: 'error', error: new ApiError(0, '', NOT_READ) });
                else if (error instanceof ApiError) setState({ status: 'error', error });
                else throw error;
            },
        );
        return () => {
            cancelled = true;
        };
    }, [path, attempt]);
    useCountedQuery(state.status);

    return { ...state, retry };
}

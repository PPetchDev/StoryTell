'use client';

import { useState } from 'react';

import { apiFetch } from '@/lib/api';

// public/offline.html is the same screen, served by the service worker when this Next.js
// server can't be reached either. Keep the two in step (it has no edits to keep, so no `waiting` line).
export function CantConnect({ onRecovered, waiting = 0 }: { onRecovered: () => Promise<void>; waiting?: number }) {
    const [checking, setChecking] = useState(false);
    const [stillDown, setStillDown] = useState(false);

    const retry = async () => {
        setChecking(true);
        try {
            await apiFetch('/health');
            await onRecovered();
        } catch {
            setStillDown(true);
            setChecking(false);
        }
    };

    return (
        <main className="page">
            <h1>Storytell can&apos;t be reached right now.</h1>
            <p>Try again in a minute. If it keeps happening, tell the owner.</p>
            {waiting > 0 && (
                <p className="notice">
                    {waiting === 1 ? 'An edit' : `${waiting} edits`} couldn&apos;t be saved yet. {waiting === 1 ? 'It is' : 'They are'} kept
                    while this tab stays open, and saved when Try again connects.
                </p>
            )}
            <button type="button" className="button" onClick={retry} disabled={checking} aria-busy={checking}>
                {checking ? 'Trying…' : 'Try again'}
            </button>
            {/* There from the start and empty, so the result of a retry is read out (audit L7). */}
            <p className="muted" role="status">
                {stillDown && !checking ? "Still can't connect." : ''}
            </p>
            <h2 className="mt-8 mb-2 text-md font-semibold text-muted">If you run this yourself</h2>
            <p className="mt-0">Storytell AI can&apos;t reach the computer it runs on. Check that:</p>
            <ul className="m-0 mb-6 rounded-md bg-surface py-4 pr-4 pl-9">
                <li>this device is connected to the internet</li>
                <li>that computer (a server, or your own PC) is on</li>
                <li>if you reach it through a VPN, the VPN is connected on this device</li>
            </ul>
        </main>
    );
}

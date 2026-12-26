'use client';

import { useEffect } from 'react';

import { applyTheme, onPhoneThemeChange, resolvedTheme, useThemeChoice } from '@/lib/theme';
import { COME_ATTRIBUTE, COME_KEY } from '@/lib/theme-script';

/**
 * What Home and a Chat are written in, asked for before their words are here, in Thai too: a file that
 * comes later has a whole long Chat laid out again.
 */
const FIRST_TYPE = [
    ['400 1em Kanit', 'aก'],
    ['500 1em Kanit', 'a'],
    ['600 1em Kanit', 'aก'],
    ['italic 800 1em Kanit', 'a'],
    ['400 1em Sarabun', 'aก'],
] as const;

/** Long enough for the first answers of the API on a slow line. */
const GRAIN_AFTER_MS = 1500;

/** The type counts from now on, the grain a little later, and both from the first paint the next time (lib/theme-script.ts). */
function come() {
    const root = document.documentElement;
    if (root.hasAttribute(COME_ATTRIBUTE)) return;
    root.setAttribute(COME_ATTRIBUTE, 'type');
    setTimeout(() => root.setAttribute(COME_ATTRIBUTE, 'all'), GRAIN_AFTER_MS);
    for (const [font, text] of FIRST_TYPE) document.fonts?.load(font, text).catch(() => {});
    try {
        window.localStorage.setItem(COME_KEY, '1');
    } catch {
        // No storage: the next opening waits for the scripts again.
    }
}

/**
 * Keeps <html data-theme> and the browser chrome's colour in step with the Theme setting and, for
 * Match phone, with the phone's own setting as it changes. The root layout's head script set both
 * before the first paint; this takes over once React runs.
 */
export function ThemeSync() {
    const choice = useThemeChoice();
    useEffect(come, []);
    useEffect(() => {
        applyTheme(resolvedTheme(choice));
        if (choice !== 'system') return;
        return onPhoneThemeChange(() => applyTheme(resolvedTheme('system')));
    }, [choice]);
    return null;
}

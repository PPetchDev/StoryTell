'use client';

import { useEffect } from 'react';

import { guardSecondTaps } from '@/lib/second-tap';

/** Mounted once in the root layout; see lib/second-tap.ts. */
export function SecondTapGuard() {
    useEffect(guardSecondTaps, []);
    return null;
}

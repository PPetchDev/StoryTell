'use client';

import Link from 'next/link';

import { useState } from 'react';

import { WelcomeTour } from '@/components/home/welcome-tour';
import { ChevronRightIcon } from '@/components/icons';
import { useLowCredit } from '@/components/low-credit';
import { setTourSeen } from '@/lib/welcome-tour';

const ROW = [
    'flex min-h-16 items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 text-text no-underline',
    '[-webkit-tap-highlight-color:transparent] hover:bg-surface-raised active:bg-surface-raised',
].join(' ');

const ROWS = [
    { href: '/personas', title: 'Personas', sub: "Who you play as in a Chat, in place of the Story's Role." },
    { href: '/usage', title: 'Usage', sub: 'What your credit paid for this month.' },
    { href: '/settings', title: 'Settings', sub: 'Theme, text size, saved replies and more.' },
];

/** Me (brief home-make-me, section 7): the pages about the person, and the welcome tour again. */
export default function MePage() {
    const [touring, setTouring] = useState(false);
    const credit = useLowCredit().lines;
    // Back to not seen, and open at step 1 on the spot; closing it marks it seen again.
    const showTour = () => {
        setTourSeen(false);
        setTouring(true);
    };
    return (
        <main className="max-w-[36rem]">
            <div className="page-header mb-1">
                <h1>Me</h1>
            </div>
            <p className="muted mt-0 mb-4">Who you play as, what your credit paid for, and how the app looks.</p>
            <ul className="m-0 mb-4 flex list-none flex-col gap-2 p-0">
                {ROWS.map((row) => (
                    <li key={row.href}>
                        <Link href={row.href} className={ROW}>
                            <span className="flex min-w-0 flex-1 flex-col">
                                <strong>{row.title}</strong>
                                {row.href === '/usage' && credit.length > 0 ? (
                                    <span className="text-md font-semibold text-warning">{credit.map((line) => line.text).join(' ')}</span>
                                ) : (
                                    <span className="text-md text-muted">{row.sub}</span>
                                )}
                            </span>
                            <ChevronRightIcon className="flex-none text-muted" />
                        </Link>
                    </li>
                ))}
            </ul>
            <button type="button" className="button button-quiet w-full sm:w-auto" onClick={showTour}>
                Show the welcome tour again
            </button>
            {touring && <WelcomeTour onClose={() => setTouring(false)} />}
        </main>
    );
}

'use client';

import { useState } from 'react';

import { PencilIcon, PlayIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet/sheet';
import { pageChanged } from '@/lib/second-tap';
import { setTourSeen } from '@/lib/welcome-tour';

const STEPS = [
    {
        title: 'Play',
        icon: <PlayIcon size={28} fill="none" stroke="currentColor" />,
        text: 'Open a Story, start a Chat and write what you do or say. The AI plays the Characters and tells the story back.',
    },
    {
        title: 'Make',
        icon: <PencilIcon size={28} />,
        text: 'No Story yet? Write one idea and the AI drafts a whole Story. Or start empty, or bring in a Character card.',
    },
    {
        title: 'Me',
        icon: (
            <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="3.5" />
                <path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" />
            </svg>
        ),
        text: 'Pick who you play as (Personas), see what your credit paid for, and change how the app looks. Each reply uses a little credit.',
    },
];

/**
 * The first-run tour (brief home-make-me, section 8): three steps in a sheet over Home. Finishing,
 * Skip, Close, Escape and a tap on the dimmed page all mark it seen, so it never opens by itself again.
 */
export function WelcomeTour({ onClose }: { onClose(): void }) {
    const [step, setStep] = useState(0);
    const current = STEPS[step];
    const last = step === STEPS.length - 1;

    const finish = () => {
        setTourSeen(true);
        onClose();
    };

    return (
        <Sheet label={current.title} onClose={finish}>
            <div className="flex flex-col items-center gap-2 pt-2 text-center">
                <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent">{current.icon}</span>
                <h2 className="m-0 text-xl">{current.title}</h2>
                <p className="m-0 max-w-[30rem] text-text">{current.text}</p>
                <p className="m-0 flex items-center gap-2 text-md text-muted" role="status">
                    <span>
                        {step + 1} of {STEPS.length}
                    </span>
                    <span className="flex gap-1.5" aria-hidden="true">
                        {STEPS.map((entry, index) => (
                            <span key={entry.title} className={`size-2 rounded-full ${index === step ? 'bg-accent' : 'bg-quiet-fill'}`} />
                        ))}
                    </span>
                </p>
                <div className="mt-2 flex w-full flex-col gap-2">
                    <button type="button" className="button w-full" onClick={last ? finish : () => {
                        setStep(step + 1);
                        pageChanged();
                    }}>
                        {last ? 'Got it' : 'Next'}
                    </button>
                    {!last && (
                        <button type="button" className="button w-full bg-transparent font-semibold text-muted hover:text-text active:bg-quiet-fill" onClick={finish}>
                            Skip
                        </button>
                    )}
                </div>
            </div>
        </Sheet>
    );
}

'use client';

import { ReactNode, useState } from 'react';

import { ActionGlyph, CueGlyph, MicGlyph, NovelGlyph, SavedGlyph, SendGlyph, SuggestGlyph } from '@/components/chat/chat-glyphs';
import { DiceIcon, FaceIcon, MapIcon, MoreIcon, PencilIcon, PlayIcon, StopIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet/sheet';
import { setChatTourSeen } from '@/lib/chat-tour';

/** What a tool costs, always in words (brief 2026-12-08-chat, section 9.3); Roll and Face call no AI, so they are Free. */
export type Tag = 'Uses credit' | 'Free';

export interface Row {
    name: string;
    icon: ReactNode;
    text: string;
    tag?: Tag;
    sub?: string;
}

export interface Step {
    title: string;
    /** A line under the title, before the rows. */
    intro?: string;
    rows: Row[];
    after?: string;
}

/** The words of section 9.4, exactly; the icons are the ones on the real buttons. */
const STEPS: Step[] = [
    {
        title: 'Write and send',
        rows: [
            { name: 'Send', icon: <SendGlyph />, text: 'Send what you wrote.', tag: 'Uses credit' },
            { name: 'Continue', icon: <PlayIcon size={18} />, text: 'Empty box? Tap Continue to let the story go on.', tag: 'Uses credit' },
            { name: 'Stop', icon: <StopIcon size={18} />, text: 'Stops a reply that is being written.', tag: 'Free' },
        ],
        after: 'Each reply uses a little text credit. The cost shows under the reply.',
    },
    {
        title: 'Help with your message',
        rows: [
            { name: 'Suggest', icon: <SuggestGlyph />, text: 'Shows a few replies to pick from.', tag: 'Uses credit' },
            { name: 'Write for me', icon: <PencilIcon size={18} />, text: 'The AI writes your message. You can undo it.', tag: 'Uses credit' },
            { name: 'Saved', icon: <SavedGlyph />, text: 'Your own saved lines, ready to use.', tag: 'Free' },
        ],
    },
    {
        title: 'Make it yours',
        rows: [
            { name: 'Action', icon: <ActionGlyph />, text: 'Puts *stars* around what you do, like *opens the door*.', tag: 'Free' },
            { name: 'Cue', icon: <CueGlyph />, text: 'A few words that steer the next reply only.', tag: 'Free' },
            { name: 'Roll', icon: <DiceIcon size={20} />, text: 'Roll the dice for this message.', tag: 'Free' },
            { name: 'Face', icon: <FaceIcon size={20} />, text: 'Pick the face you show in this message.', tag: 'Free' },
            { name: 'Dictate', icon: <MicGlyph />, text: 'Speak instead of typing.', tag: 'Uses credit', sub: 'Paid from the picture and voice credit.' },
        ],
    },
    {
        title: 'Around the story',
        rows: [
            { name: 'Map', icon: <MapIcon size={20} />, text: "Your Story's Places on one page, and who is here. Look only for now.", tag: 'Free' },
            { name: 'Novel', icon: <NovelGlyph />, text: "One part of the story at a time, with the speaker's picture. Tap Novel again to go back.", tag: 'Free' },
            {
                name: 'Speak next',
                icon: <FaceIcon size={20} />,
                text: 'Tap a face to ask that Character to speak in the next reply.',
                tag: 'Free',
            },
            { name: 'Menu', icon: <MoreIcon size={20} />, text: 'The Chat menu has Chapters, Book, Memory and more. It also shows this tour again.' },
        ],
    },
];

const TAG_LOOK: Record<Tag, string> = {
    'Uses credit': 'border-banner-line bg-banner-surface',
    Free: 'border-line bg-surface',
};

function TourRow({ row }: { row: Row }) {
    return (
        <li className="flex items-start gap-2.5">
            {/* The real icon in its 36px ring, as on the button. */}
            <span className="grid size-9 shrink-0 place-items-center rounded-full border border-field-line bg-surface text-muted" aria-hidden="true">
                {row.icon}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-start justify-between gap-x-2">
                    <span className="min-w-0 font-semibold text-text">{row.name}</span>
                    {row.tag && (
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-text ${TAG_LOOK[row.tag]}`}>{row.tag}</span>
                    )}
                </span>
                <span className="text-sm text-text">{row.text}</span>
                {row.sub && <span className="text-sm text-muted">{row.sub}</span>}
            </span>
        </li>
    );
}

/**
 * The frame of a tour (brief 2026-12-08-chat, section 9; the Story editor's tour reuses it): steps in
 * a sheet, a counter with dots, Next / Got it, and Skip. Every way out (finishing, Skip, Close, Escape,
 * a tap on the dimmed page) calls `onFinish`.
 */
export function TourSheet({ steps, onFinish, name }: { steps: Step[]; onFinish(): void; name: string }) {
    const [step, setStep] = useState(0);
    const current = steps[step];
    const last = step === steps.length - 1;
    const finish = onFinish;

    return (
        <Sheet label={current.title} onClose={finish}>
            {/* Tight enough that step 3, the longest, shows Next and Skip at 320x640 with no scroll (review, 9.3). */}
            <div className="flex flex-col gap-2" {...{ [`data-${name}`]: '' }}>
                <h2 className="m-0 text-lg">{current.title}</h2>
                {current.intro && <p className="m-0 text-sm text-muted">{current.intro}</p>}
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {current.rows.map((row) => (
                        <TourRow key={row.name} row={row} />
                    ))}
                </ul>
                {current.after && <p className="m-0 text-sm text-muted">{current.after}</p>}
                <p className="m-0 flex items-center justify-center gap-2 text-sm text-muted" role="status">
                    <span>
                        <span className="sr-only">Step </span>
                        {step + 1} of {steps.length}
                    </span>
                    <span className="flex gap-1.5" aria-hidden="true">
                        {steps.map((entry, index) => (
                            <span key={entry.title} className={`size-2 rounded-full ${index === step ? 'bg-accent' : 'bg-quiet-fill'}`} />
                        ))}
                    </span>
                </p>
                <div className="flex w-full flex-col gap-1">
                    <button type="button" className="button w-full" onClick={last ? finish : () => setStep(step + 1)}>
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

/**
 * The Chat tour (brief 2026-12-08-chat, section 9): four steps in a sheet over the Chat that name
 * every tool shown as an icon only. Finishing, Skip, Close, Escape and a tap on the dimmed page all
 * mark it seen, so it never opens by itself again; the Chat menu's "Show the Chat tour" brings it back.
 */
export function ChatTour({ onClose }: { onClose(): void }) {
    const finish = () => {
        setChatTourSeen(true);
        onClose();
    };
    return <TourSheet steps={STEPS} onFinish={finish} name="chat-tour" />;
}

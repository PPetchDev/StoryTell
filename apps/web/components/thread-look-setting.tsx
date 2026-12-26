'use client';

import { useId } from 'react';

import { setThreadNovel, setThreadPictures, useThreadNovel, useThreadPictures } from '@/lib/thread-look';

import { EVERY_CHAT, segment, SEGMENT_INPUT, segments, SETTING_ROW } from './text-size-setting';

interface TwoWaysProps {
    title: string;
    note: string;
    name: string;
    options: readonly [on: string, off: string];
    value: boolean;
    onChange(value: boolean): void;
    /** As a row of "This Chat", without the card. */
    inChat: boolean;
}

/** A card with two named choices, as the Theme setting's: it applies at once and only on this device. */
function TwoWays({ title, note, name, options, value, onChange, inChat }: TwoWaysProps) {
    const headingId = useId();
    const choice = (
        <div className={segments(inChat)} role="radiogroup" aria-labelledby={headingId}>
            {options.map((label, index) => (
                <label key={label} className={`${segment(inChat)} px-3.5`}>
                    <input className={SEGMENT_INPUT} type="radio" name={name} value={label} aria-label={label} checked={value === (index === 0)} onChange={() => onChange(index === 0)} />
                    <span aria-hidden="true">{label}</span>
                </label>
            ))}
        </div>
    );
    if (inChat) {
        return (
            <div className={SETTING_ROW}>
                <span className="flex flex-col">
                    <span id={headingId} className="text-[1.0625rem] leading-[1.3] font-semibold">{title}</span>
                    <span className="text-[0.90625rem] leading-[1.35] text-muted">{EVERY_CHAT}</span>
                </span>
                {choice}
            </div>
        );
    }
    return (
        <section className="card">
            <h3 id={headingId} className="card-title">{title}</h3>
            <p className="muted">{note}</p>
            {choice}
        </section>
    );
}

/** Settings' "Chat text": the thread read like a novel, or as chat bubbles. */
export function ThreadTextSetting({ inChat = false }: { inChat?: boolean }) {
    return (
        <TwoWays
            title="Chat text"
            note="Read the Chat like a novel, or as chat bubbles. It is kept on this device only."
            name="thread-text"
            options={['Novel', 'Bubbles']}
            value={useThreadNovel()}
            onChange={setThreadNovel}
            inChat={inChat}
        />
    );
}

/** Settings' "Pictures in the Chat": the large picture above a speaker's first line, or none. */
export function ThreadPicturesSetting({ inChat = false }: { inChat?: boolean }) {
    return (
        <TwoWays
            title="Pictures in the Chat"
            note="A large picture of who speaks, in the place they are. It is kept on this device only."
            name="thread-pictures"
            options={['On', 'Off']}
            value={useThreadPictures()}
            onChange={setThreadPictures}
            inChat={inChat}
        />
    );
}

'use client';

import Link from 'next/link';
import { MouseEvent, ReactNode } from 'react';

import { ChevronRightIcon } from '@/components/icons';

/** The rows of a page of the door, with a thin line between them. */
export const ROWS = 'm-0 list-none divide-y-[1.5px] divide-line border-t-[1.5px] border-line p-0';

/** A small heading over a group of rows. */
export const GROUP_LABEL = 'mt-4 mb-0.5 text-note font-semibold text-muted';

/** 58px, 52 on a short screen (brief part 2); its ring inside, since the sheet's edge would clip one outside. */
const ROW = [
    'bare-button group flex min-h-[58px] w-full items-center gap-3.5 rounded-md py-[5px] max-[359px]:gap-2 text-left text-text no-underline',
    '[@media(max-height:699px)]:min-h-13 [@media(max-height:699px)]:py-1',
    'cursor-pointer press focus-ring-inset active:bg-surface-raised',
    'aria-disabled:cursor-not-allowed',
].join(' ');

interface RowWords {
    label: string;
    /** What is in it now, or what it does: one line, then …, unless `whole`. */
    line: string;
    whole?: boolean;
    /** The line is a list of what is inside, "Text size, name, copies": the words that do not fit are left out whole; only a first one too long by itself is cut. */
    list?: boolean;
}

/** One line high, and each word wraps as a whole: those that would start a second line are not seen. */
function ListLine({ line }: { line: string }) {
    return (
        <span className="flex h-[1.35em] flex-wrap overflow-hidden text-[0.90625rem] leading-[1.35] text-muted max-[359px]:text-sm max-[359px]:leading-[1.35]" data-list-line="">
            {line.split(', ').map((word, index) => (
                <span key={index} className="max-w-full truncate whitespace-pre">
                    {index > 0 && ', '}
                    {word}
                </span>
            ))}
        </span>
    );
}

function Words({ label, line, whole = false, list = false, off = false, danger = false }: RowWords & { off?: boolean; danger?: boolean }) {
    return (
        <span className="flex min-w-0 flex-1 flex-col">
            <span className={`text-[1.0625rem] leading-[1.3] font-semibold ${off ? 'text-faint' : danger ? 'text-danger' : ''}`}>{label}</span>{' '}
            {list && !off ? <ListLine line={line} /> : <span className={`text-[0.90625rem] leading-[1.35] text-muted ${whole || off ? '[overflow-wrap:anywhere]' : 'truncate'}`}>{line}</span>}
        </span>
    );
}

const RowIcon = ({ children }: { children: ReactNode }) => <span className="grid w-[34px] shrink-0 place-items-center text-text">{children}</span>;
const Chevron = () => <ChevronRightIcon size={18} className="shrink-0 text-muted" />;

interface DoorRowProps extends RowWords {
    /** Names the row, for focus to come back to it from its page. */
    id: string;
    icon?: ReactNode;
    /** Off: a tap does nothing. It keeps its focus stop, so a screen reader hears the reason too. */
    off?: boolean;
    /** Why it is off, in place of its line, where that lasts longer than a moment. */
    whyOff?: string | null;
    danger?: boolean;
    /** It does something here and now, and leads nowhere: no arrow. */
    ends?: boolean;
    onTap(): void;
}

/** A row that opens something. */
export function DoorRow({ id, icon, label, line, whole, list, off = false, whyOff = null, danger, ends = false, onTap }: DoorRowProps) {
    return (
        <li>
            <button type="button" className={ROW} data-door-row={id} title={whyOff ?? line} aria-disabled={off || undefined} onClick={() => !off && onTap()}>
                {icon && <RowIcon>{icon}</RowIcon>}
                <Words label={label} line={off && whyOff ? whyOff : line} whole={whole} list={list} off={off} danger={danger} />
                {!off && !ends && <Chevron />}
            </button>
        </li>
    );
}

/** A row that leads to another page: a real link, so it can be opened in a new tab too. */
export function DoorLink({ id, icon, label, line, whole, list, href, onLeave }: RowWords & { id: string; icon?: ReactNode; href: string; onLeave(href: string): void }) {
    const leave = (event: MouseEvent) => {
        // Another tab or window: the browser's own.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onLeave(href);
    };
    return (
        <li>
            <Link href={href} className={ROW} data-door-row={id} title={line} onClick={leave}>
                {icon && <RowIcon>{icon}</RowIcon>}
                <Words label={label} line={line} whole={whole} list={list} />
                <Chevron />
            </Link>
        </li>
    );
}

/** A file to save: the page stays put. */
export function DoorDownload({ id, label, line, href }: RowWords & { id: string; href: string }) {
    return (
        <li>
            <a href={href} className={ROW} data-door-row={id} title={line} download>
                <Words label={label} line={line} />
            </a>
        </li>
    );
}

/** A switch's track and knob: 3:1 when off, the accent when on. */
const TRACK = [
    'relative h-7 w-[46px] shrink-0 rounded-full border-2 border-field-line bg-quiet-fill',
    'group-aria-checked:border-accent-fill group-aria-checked:bg-accent-fill group-aria-disabled:opacity-55',
    'motion-safe:transition-colors motion-safe:duration-base',
].join(' ');
const KNOB = 'absolute top-[3px] left-[3px] size-[18px] rounded-full bg-text group-aria-checked:translate-x-[18px] group-aria-checked:bg-accent-text motion-safe:transition-transform motion-safe:duration-base';

/** A real switch: the door stays open, and what it does stays in its line. */
export function DoorSwitch({ id, label, line, whole, on, off = false, whyOff = null, onChange }: RowWords & { id: string; on: boolean; off?: boolean; whyOff?: string | null; onChange(on: boolean): void }) {
    return (
        <li>
            <button type="button" role="switch" aria-checked={on} aria-disabled={off || undefined} className={ROW} data-door-row={id} onClick={() => !off && onChange(!on)}>
                <Words label={label} line={off && whyOff ? whyOff : line} whole={whole} />
                <span aria-hidden="true" className={TRACK}>
                    <span className={KNOB} />
                </span>
            </button>
        </li>
    );
}

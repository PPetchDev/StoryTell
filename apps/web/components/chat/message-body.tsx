import { CSSProperties, Fragment, ReactNode, useContext, useId, useMemo, useRef } from 'react';

import { MessageTabStop } from '@/components/chat/chat-classes';
import { useCalled, useCastCharacter, useCastLookup, useCharacterProfile } from '@/components/chat/character-profile';
import { useSmallPictures } from '@/components/chat/late-pictures';
import { usePersonaPicture, usePersonaPictureCrop, useYourFace } from '@/components/chat/persona-pictures';
import { RoundFace, SpeakerBanner, useNear } from '@/components/chat/speaker-banner';
import { PortraitImage } from '@/components/portrait/portrait-image';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { Cast, characterColour, Portrait, Portraits } from '@/lib/character-colour';
import { DiceIcon } from '@/components/icons';
import { Message, MessagePart, MessageRoll, ROLL_OUTCOME_LABELS, signedStat } from '@/lib/chat';
import { FaceEmotion, linePicture } from '@/lib/expressions';
import { speechRuns } from '@/lib/novel-text';
import { firstLines, hasPicture, picturedLines, PicturedLines, pictureFile } from '@/lib/speaker-banner';
import type { BannerStage } from '@/lib/stage';
import { referenceImageUrl } from '@/lib/story';
import { personaImageUrl } from '@/lib/persona';

import { useShownText } from './shown-text';

/** `*…*` spans as italics, in the user's lines and in Characters' speech; the stored text is unchanged. */
export function withActions(text: string): ReactNode[] {
    return text.split(/(\*[^*\n]+\*)/g).map((piece, index) =>
        index % 2 === 1 ? <em key={index}>{piece.slice(1, -1)}</em> : piece,
    );
}

/** Thai letters (U+0E00–U+0E7F). */
const THAI = /[฀-๿]/g;

/**
 * The language of a line (audit M29): Thai when most of its letters are Thai, so a screen reader
 * reads it with a Thai voice under the app's English `<html lang>`. Undefined leaves it English.
 */
export function langOf(text: string): 'th' | undefined {
    const thai = text.match(THAI)?.length ?? 0;
    if (thai === 0) return undefined;
    const letters = text.match(/\p{L}/gu)?.length ?? 0;
    return thai * 2 >= letters ? 'th' : undefined;
}

/** Story text's size: the text-size preference sets --story-size on an ancestor; M is the fallback. */
const STORY_SIZE = 'text-[length:var(--story-size,1.0625rem)]';

/** A bubble's text: wraps anywhere, keeps the line breaks it was written with. */
const BUBBLE = 'm-0 px-3.5 py-2 leading-normal whitespace-pre-wrap [overflow-wrap:anywhere]';

/** The name over a line: small and bold. */
const LINE_NAME = 'mt-0.5 mb-1 text-sm font-semibold';

/** Beside a line: the 36px round picture. */
const AVATAR = 'size-9 shrink-0 rounded-full object-cover text-note';

/** A round picture beside a line: the Character's Portrait, or their initial on their colour. */
function Avatar({ name, colour, portrait, light = false }: { name: string; colour: string; portrait?: Portrait; light?: boolean }) {
    return <CharacterPortrait name={name} colour={colour} portrait={portrait} light={light} className={AVATAR} />;
}

/** What the user wrote, under the identity they wore: a purple bubble on the right. */
/**
 * A User Message's Roll under its bubble (CONTEXT.md, "Roll"): what the d20 showed, the number it
 * needed and how it came out, in words, never by colour alone. `'pending'` while the Message is
 * being sent: the dice are thrown by the app, so there is no number yet.
 */
export function RollLine({ roll }: { roll: MessageRoll | 'pending' }) {
    return (
        <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-surface-raised px-2.5 py-1 text-xs text-text" data-roll>
            <DiceIcon size={14} className="shrink-0" />
            {roll === 'pending' ? (
                'Rolling…'
            ) : (
                <>
                    <span className="sr-only">Roll: </span>
                    <strong className="font-semibold">{roll.value}</strong>
                    {/* The Stat it was made for (.scratch/judge-rolls/spec.md): "+2 Strength". */}
                    {roll.stat && (
                        <span data-roll-stat>
                            {signedStat(roll.stat.bonus)} {roll.stat.name}
                        </span>
                    )}
                    <span className="text-muted">needed {roll.target}</span>
                    <strong className="font-semibold">{ROLL_OUTCOME_LABELS[roll.outcome]}</strong>
                </>
            )}
        </p>
    );
}

export function UserLine({
    identityName,
    text,
    roll = null,
    personaId = null,
    face = null,
}: {
    identityName: string;
    text: string;
    roll?: MessageRoll | 'pending' | null;
    /** The Persona it was written as: its picture shows in place of the initial (.scratch/persona-image/spec.md). */
    personaId?: number | null;
    /** The face it was written with (.scratch/your-faces/spec.md): its Expression shows when the Role or Persona has one. */
    face?: FaceEmotion | null;
}) {
    const picture = usePersonaPicture(personaId);
    const pictureCrop = usePersonaPictureCrop(personaId);
    const faced = useYourFace(personaId, face);
    return (
        <div className={`flex items-start justify-end gap-2 ${STORY_SIZE}`}>
            <div className="flex max-w-[calc(100%_-_2.75rem)] min-w-0 flex-col items-end">
                {/* Not the accent: over a bright Backdrop it reads 3.2:1. */}
                <p className={`${LINE_NAME} text-muted`}>{identityName}</p>
                <p className={`${BUBBLE} rounded-xl rounded-tr-[0.3rem] bg-accent-fill text-accent-text`} lang={langOf(text)}>
                    {withActions(text)}
                </p>
                {roll && <RollLine roll={roll} />}
            </div>
            {faced ? (
                <span className="relative shrink-0" data-your-face={faced.emotion}>
                    <PortraitImage portrait={{ src: referenceImageUrl(faced.imagePath), crop: faced.crop ?? pictureCrop }} className="size-9" />
                </span>
            ) : picture ? (
                // Its face square (.scratch/your-faces/spec.md), so a full-length picture shows the face.
                <PortraitImage portrait={{ src: personaImageUrl(picture, 320), crop: pictureCrop }} className="size-9 shrink-0" imageData="persona-picture" />
            ) : (
                <Avatar name={identityName} colour="var(--accent-fill)" light />
            )}
        </div>
    );
}

/** Read aloud's highlight: an outline round the part being read, in the speaker's colour. */
const READING_NOW = 'rounded-sm outline-2 outline-offset-3 outline-solid';

interface SpeechProps {
    part: Extract<MessagePart, { kind: 'speech' }>;
    cast: Cast;
    portraits: Portraits;
    /** Read aloud is reading this line: outlined in the Character's colour. */
    reading?: boolean;
    /** Its place in the reply, marked on it for the pictures that come late (late-pictures.tsx). */
    index: number;
}

/** The round picture beside a line: in a Chat a tap on it opens their profile, unless a banner right above does. */
function SpeakerPicture({ part, cast, portraits, bannered = false, steady = false }: Omit<SpeechProps, 'reading' | 'index'> & { bannered?: boolean; steady?: boolean }) {
    const tabStop = useContext(MessageTabStop);
    const colour = characterColour(part.characterId, cast);
    // In a Chat the cast is at hand, so the line shows its Expression (.scratch/expressions/spec.md); elsewhere
    // (the Opening preview, never judged) the Portrait.
    const character = useCastCharacter(part.characterId);
    const round = character ? linePicture(character, part.emotion).round : null;
    const portrait = round || part.characterId === null ? undefined : portraits[part.characterId];
    const openProfile = useCharacterProfile(part.characterId);
    const avatar =
        round && round.kind !== 'initial' ? <RoundFace src={round.src} crop={round.crop} /> : <Avatar name={part.speakerName} colour={colour} portrait={portrait} />;
    if (openProfile && !bannered) {
        return (
            // A 44px target, seen by the layout too: a 36px button's inset hit-area read 36px to taps under it (docs/ui-audit-2026-11-21.md, L1).
            <button
                type="button"
                className="bare-button relative grid size-11 shrink-0 place-items-center rounded-full press focus-ring"
                aria-label={`Profile of ${part.speakerName}`}
                tabIndex={tabStop ? undefined : -1}
                onClick={openProfile}
            >
                {avatar}
            </button>
        );
    }
    // As wide as the button: a Character met in this very reply gets one once it is stored, and a wider column then moved the text.
    return character || steady ? <span className="grid size-11 shrink-0 place-items-center">{avatar}</span> : avatar;
}

/**
 * A Character's line: their picture, their name in their colour, and the line in a bubble. In a
 * Chat, a tap on the picture opens the Character's profile.
 */
function Speech({
    part,
    cast,
    portraits,
    reading = false,
    bannered = false,
    index,
}: SpeechProps & {
    /** Right under their banner: its plate opens the profile, so the round picture is only to look at. */
    bannered?: boolean;
}) {
    const nameId = useId();
    const called = useCalled(part.characterId, part.speakerName);
    const colour = characterColour(part.characterId, cast);
    return (
        <div
            className={`flex items-start gap-2 ${reading ? `${READING_NOW} outline-(color:--speaker-colour)` : ''}`}
            style={{ '--speaker-colour': colour } as CSSProperties}
            role="group"
            aria-labelledby={nameId}
            aria-current={reading ? 'true' : undefined}
            data-line={index}
        >
            <SpeakerPicture part={part} cast={cast} portraits={portraits} bannered={bannered} />
            <div className="flex max-w-[calc(100%_-_2.75rem)] min-w-0 flex-col">
                <p id={nameId} className={`${LINE_NAME} text-(color:--speaker-colour)`}>
                    {called}
                </p>
                <p className={`${BUBBLE} self-start rounded-xl rounded-tl-[0.3rem] bg-surface-raised text-text [&_em]:text-muted`} lang={langOf(part.text)}>
                    {withActions(part.text)}
                </p>
            </div>
        </div>
    );
}

/** A paragraph of novel text: the story's serif, at most 42rem wide, with more room between lines of Thai for its tone marks. */
function novelParagraph(lang: 'th' | undefined): string {
    return `m-0 max-w-[42rem] font-story whitespace-pre-wrap [overflow-wrap:anywhere] ${lang === 'th' ? 'leading-[1.8]' : 'leading-[1.6]'}`;
}

/** The speaker's name at the start of a line in novel text: the app's own type, upright, in their colour. */
const SPEAKER = 'font-sans text-[0.92em] leading-[1.2] font-semibold not-italic text-(--speaker-colour)';

/** The name itself as the button for their profile: 44px high to a finger, and no higher than the words on the line. */
const SPEAKER_BUTTON = "bare-button relative rounded-sm press focus-ring after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 after:content-['']";

/**
 * A Character's line as a novel has it: who speaks, then the words in quotes, the actions outside them.
 * The name and the quotes are drawn, not stored. With no picture right above it, the line has their
 * round one at its start, the words beside and under it, with its room kept from the first paint.
 */
function NovelSpeech({
    part,
    cast,
    portraits,
    reading = false,
    index,
    face,
    nameOpens,
}: SpeechProps & {
    /** Their round picture stands at the start of the line. */
    face: boolean;
    /** The name opens their profile: the Chat shows no picture that would. */
    nameOpens: boolean;
}) {
    const nameId = useId();
    const tabStop = useContext(MessageTabStop);
    const openProfile = useCharacterProfile(part.characterId);
    const lang = langOf(part.text);
    const slant = lang === 'th' ? 'not-italic' : 'italic';
    const outline = reading ? `${READING_NOW} outline-(color:--speaker-colour)` : '';
    const called = useCalled(part.characterId, part.speakerName);
    const name = <span id={nameId}>{called}</span>;
    return (
        <div
            className={`relative flow-root ${face ? outline : ''}`}
            role="group"
            aria-labelledby={nameId}
            style={{ '--speaker-colour': characterColour(part.characterId, cast) } as CSSProperties}
            data-line={index}
        >
            {face && (
                // The 44px target hangs 4px out at the top and the left, so the picture lines up with the text and the line is 40px at least.
                <span className="float-left -mt-1 mr-1 -ml-1">
                    <SpeakerPicture part={part} cast={cast} portraits={portraits} steady />
                </span>
            )}
            <p className={`${novelParagraph(lang)} text-text ${face ? '' : outline}`} aria-current={reading ? 'true' : undefined}>
                <span className={SPEAKER}>
                    {nameOpens && openProfile ? (
                        <button type="button" className={SPEAKER_BUTTON} aria-label={`Profile of ${part.speakerName}`} tabIndex={tabStop ? undefined : -1} onClick={openProfile}>
                            {name}
                        </button>
                    ) : (
                        name
                    )}
                    :
                </span>{' '}
                <span lang={lang}>
                    {speechRuns(part.text).map((run, at) =>
                        run.kind === 'said' ? (
                            <span key={at} className="before:content-['“'] after:content-['”']">
                                {run.words.map((word, place) => (word.stress ? <em key={place}>{word.text}</em> : word.text))}
                            </span>
                        ) : run.kind === 'action' ? (
                            <em key={at} className={`text-muted ${slant}`}>
                                {run.text}
                            </em>
                        ) : (
                            run.text
                        ),
                    )}
                </span>
            </p>
        </div>
    );
}

/** Narration as a novel has it: upright and muted, with no mark. */
function NovelNarration({ text, reading = false }: { text: string; reading?: boolean }) {
    const lang = langOf(text);
    return (
        <p className={`${novelParagraph(lang)} text-muted ${reading ? `${READING_NOW} outline-accent` : ''}`} lang={lang} aria-current={reading ? 'true' : undefined}>
            {text}
        </p>
    );
}

/** Narration: an italic line marked with ≡, outside any bubble. */
function Narration({ text, reading = false }: { text: string; reading?: boolean }) {
    return (
        <div className={`flex items-start gap-2.5 px-1 ${reading ? `${READING_NOW} outline-accent` : ''}`} aria-current={reading ? 'true' : undefined}>
            {/* Sits on the first line of text. */}
            <svg className="mt-1 shrink-0 text-muted" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M2 4h12M2 8h12M2 12h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <p className="m-0 leading-[1.55] whitespace-pre-wrap text-muted italic [overflow-wrap:anywhere]" lang={langOf(text)}>
                {text}
            </p>
        </div>
    );
}

interface MessageBodyProps {
    message: Message;
    cast: Cast;
    /** The cast's Reference images by Character id; a Character without one shows their initial. */
    portraits?: Portraits;
    /** The part Read aloud is reading, highlighted; null while it isn't reading this Message. */
    readingNow?: ReadingNow | null;
    /** What a speaker's pictures show behind and on them at this Message; null (or left out) for no pictures. */
    pictures?: BannerStage | null;
    /** Reads like a novel ("Chat text"); left out, as chat bubbles. */
    novel?: boolean;
}

/** Where Read aloud is in a Message: a part, and for narration its paragraph as split below. */
export interface ReadingNow {
    partIndex: number;
    paragraph: number | null;
}

/**
 * A Message's story text as chat lines, or as novel text (spec: "Message rendering", revised for the chat-bubble
 * look): an AI Message as its parts in order, narration as italic lines and each speech part as
 * its speaker's bubble; a User Message as a bubble on the right.
 */
export function MessageBody({ message, cast, portraits = {}, readingNow = null, pictures = null, novel = false }: MessageBodyProps) {
    if (message.kind === 'user') return <UserLine identityName={message.identityName} text={message.text} roll={message.roll} personaId={message.personaId} face={message.face?.emotion ?? null} />;
    return <AiMessageParts parts={message.parts} cast={cast} portraits={portraits} readingNow={readingNow} pictures={pictures} novel={novel} />;
}

const NO_PARTS: MessagePart[] = [];

/** Which of a reply's lines have a picture above them (lib/speaker-banner.ts); none with `pictures` null. */
export function usePicturedLines(parts: MessagePart[] | null, pictures: BannerStage | null): PicturedLines {
    const shown = useShownText();
    const character = useCastLookup();
    return useMemo(
        () =>
            picturedLines(
                pictures ? (parts ?? NO_PARTS) : NO_PARTS,
                shown,
                (id) => hasPicture(character(id)),
                (id, emotion) => pictureFile(character(id), pictures?.outfits[id], emotion),
            ),
        [parts, pictures, shown, character],
    );
}

/**
 * An AI Message's parts in order, stored or still being written (spec: streaming replies), as
 * shown: the Chat's On AI Messages Replace rules run on each part's text first
 * (.scratch/saved-replies-and-replace-rules/spec.md), on narration before it is split into
 * paragraphs (so a rule can remove one) and on speech before `*…*` becomes italics. Speakers'
 * names are never touched; a part a rule leaves blank isn't drawn.
 */
export function AiMessageParts({
    parts,
    cast,
    portraits = {},
    readingNow = null,
    pictures = null,
    novel = false,
}: {
    parts: MessagePart[];
    cast: Cast;
    portraits?: Portraits;
    readingNow?: ReadingNow | null;
    pictures?: BannerStage | null;
    novel?: boolean;
}) {
    const shown = useShownText();
    const root = useRef<HTMLDivElement>(null);
    const lines = usePicturedLines(parts, pictures);
    const small = useSmallPictures(parts, lines, root);
    const near = useNear(root, lines.large.length > 0);
    const opening = novel && !pictures ? firstLines(parts, shown) : null;
    const NarrationLine = novel ? NovelNarration : Narration;
    return (
        <div ref={root} className={`flex flex-col gap-3.5 ${STORY_SIZE}`} data-parts="">
            {parts.map((part, index) => {
                const text = shown(part.text);
                if (part.kind === 'narration') {
                    // One ≡ line per paragraph: the parser merges narration paragraphs into one part.
                    return text
                        .split(/\n\s*\n/)
                        .filter((paragraph) => paragraph.trim() !== '')
                        .map((paragraph, line) => (
                            <NarrationLine
                                key={`${index}-${line}`}
                                text={paragraph.trim()}
                                reading={readingNow?.partIndex === index && readingNow.paragraph === line}
                            />
                        ));
                }
                if (text.trim() === '') return null;
                const size = !pictures || part.characterId === null ? null : lines.large.includes(index) ? 'large' : small.includes(index) ? 'small' : null;
                return (
                    <Fragment key={index}>
                        {pictures && size && (
                            <SpeakerBanner
                                again={size === 'small'}
                                characterId={part.characterId!}
                                name={part.speakerName}
                                emotion={part.emotion}
                                colour={characterColour(part.characterId, cast)}
                                placePicturePath={pictures.placePicturePath}
                                sprites={pictures.outfits[part.characterId!]}
                                near={near}
                            />
                        )}
                        {novel ? (
                            <NovelSpeech
                                part={{ ...part, text }}
                                cast={cast}
                                portraits={portraits}
                                reading={readingNow?.partIndex === index}
                                index={index}
                                face={pictures !== null && size === null}
                                nameOpens={opening?.has(index) ?? false}
                            />
                        ) : (
                            <Speech part={{ ...part, text }} cast={cast} portraits={portraits} reading={readingNow?.partIndex === index} index={index} bannered={size === 'large'} />
                        )}
                    </Fragment>
                );
            })}
        </div>
    );
}

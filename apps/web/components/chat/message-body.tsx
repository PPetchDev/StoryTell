import { CSSProperties, Fragment, HTMLAttributes, ReactNode, useContext, useId, useMemo, useRef } from 'react';

import { MessageTabStop } from '@/components/chat/chat-classes';
import { useCalled, useCastCharacter, useCastLookup, useCharacterProfile, useInChat } from '@/components/chat/character-profile';
import { useSmallPictures } from '@/components/chat/late-pictures';
import { usePlayerSignature, usePlayerSource } from '@/components/chat/persona-pictures';
import { PlayerBanner, RoundFace, Side, sideOf, SpeakerBanner, useNear } from '@/components/chat/speaker-banner';
import { DiceIcon } from '@/components/icons';
import { BalloonParts, PieceDrawing } from '@/components/ink/ink';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { Cast, castPosition, characterColour, Portraits } from '@/lib/character-colour';
import { Message, MessagePart, MessageRoll, ROLL_OUTCOME_LABELS, signedStat } from '@/lib/chat';
import { FaceEmotion, linePicture, PictureSource } from '@/lib/expressions';
import { langOf } from '@/lib/lang';
import { speechRuns } from '@/lib/novel-text';
import { Piece, pieceOf } from '@/lib/signature';
import { firstLines, hasPicture, picturedLines, PicturedLines, pictureFile } from '@/lib/speaker-banner';
import type { BannerStage } from '@/lib/stage';

import { useShownText } from './shown-text';

/** An action's slant: Thai has none. */
const slantOf = (text: string) => (langOf(text) === 'th' ? 'not-italic' : 'italic');

/** `*…*` spans muted, without their stars, in the user's lines and in Characters' speech; the stored text is unchanged. */
export function withActions(text: string): ReactNode[] {
    const slant = slantOf(text);
    return text.split(/(\*[^*\n]+\*)/g).map((piece, index) =>
        index % 2 === 1 ? (
            <em key={index} className={`text-muted ${slant}`}>
                {piece.slice(1, -1)}
            </em>
        ) : (
            piece
        ),
    );
}

/** Story text: the type that is read, at the size the text-size preference sets as --story-size on an ancestor; M is the fallback. */
const STORY = 'font-story text-[length:var(--story-size,1.125rem)]';

/** What wraps anywhere and keeps the line breaks it was written with. */
const WORDS = 'm-0 leading-[1.7] whitespace-pre-wrap [overflow-wrap:anywhere]';

/** Past 1024px no line of story text is longer than this. */
const MEASURE = 'max-w-[42rem]';

/** The name at the start of a line: the app's own type, in the speaker's colour. */
const SPEAKER = 'font-sans text-[0.92em] leading-[1.2] font-semibold text-(--speaker-colour)';

/** The name itself as the button for their profile: 44px high to a finger, and no higher than the words on the line. */
const SPEAKER_BUTTON = "bare-button relative rounded-sm press focus-ring after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 after:content-['']";

/** Read aloud's highlight: an outline round the part being read, in the speaker's colour. */
const READING_NOW = 'rounded-[6px] outline-2 outline-offset-8 outline-solid';

/** Beside a line: the 36px round picture. */
const AVATAR = 'size-9 shrink-0 rounded-full object-cover text-base font-semibold';

/**
 * A User Message's Roll under its words (CONTEXT.md, "Roll"): what the d20 showed, the number it
 * needed and how it came out, in words, never by colour alone. `'pending'` while the Message is
 * being sent: the dice are thrown by the app, so there is no number yet.
 */
export function RollLine({ roll }: { roll: MessageRoll | 'pending' }) {
    return (
        <p className="-mt-1 mb-0 inline-flex items-center gap-1.5 self-end font-sans text-md text-text" data-roll>
            <DiceIcon size={16} className="shrink-0 text-muted" />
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

/**
 * The balloon right under a picture (brief 2026-12-26-ink-step-2-chat, section 4): the same in Novel and
 * Bubbles. Its width is the column's, never the words', so it does not grow sideways while they come.
 */
const BALLOON = 'balloon mt-[25px] min-h-[57px] px-[18px] pt-[13px] pb-3.5 [--balloon-ink:var(--speaker-colour)] lg:mt-[27px] lg:w-full lg:max-w-[42rem]';

/** Where it stands from 1024px, and where its tail points up to the speaker. */
const BALLOON_AT: Record<Side, { place: string; tail: string }> = {
    right: { place: 'lg:self-end', tail: '' },
    left: { place: 'lg:self-start', tail: 'right-[58%] left-auto -scale-x-100' },
    middle: { place: 'lg:self-end', tail: 'left-[47%] lg:left-[42.5%]' },
};

interface LineBalloonProps {
    side: Side;
    colour: string;
    /** The speaker's piece, where this line holds one: at the corner away from them. */
    piece: Piece | null;
    reading?: boolean;
    /** Its tail and its piece are drawn: near the view (`useNear`). Neither takes any room of its own. */
    near: boolean;
    children: ReactNode;
}

function LineBalloon({ side, colour, piece, reading = false, near, children, ...rest }: LineBalloonProps & HTMLAttributes<HTMLDivElement>) {
    const { place, tail } = BALLOON_AT[side];
    const corner = side === 'right' ? 'left' : 'right';
    // Only a piece that comes far over the paper takes room from the words; a mirrored one always does.
    const room = piece && (corner === 'right' ? { paddingRight: 30 } : piece.deep ? { paddingLeft: 30 } : null);
    return (
        <div
            className={`${BALLOON} ${place} ${reading ? `${READING_NOW} outline-(color:--speaker-colour)` : ''}`}
            data-piece={piece ? corner : undefined}
            style={{ ...room, ...({ '--speaker-colour': colour } as CSSProperties) }}
            {...rest}
        >
            {near && <BalloonParts tail={tail} piece={piece} side={corner} />}
            {children}
        </div>
    );
}

/** Whether a Message of the player's has their picture above it: wherever they have one. The one place that says so. */
function usePlayerPictured(personaId: number | null, pictures: BannerStage | null): PictureSource | null {
    const source = usePlayerSource(personaId);
    return pictures !== null && hasPicture(source) ? source : null;
}

interface UserLineProps {
    identityName: string;
    text: string;
    roll?: MessageRoll | 'pending' | null;
    /** The Persona it was written as: its picture and Signature, not the Role's (.scratch/persona-image/spec.md). */
    personaId?: number | null;
    /** The face it was written with, or the Judge gave it later (.scratch/your-faces/spec.md). */
    face?: FaceEmotion | null;
    /** The place at that Message; null for no pictures. */
    pictures?: BannerStage | null;
    /** It holds the player's piece (lib/signature.ts). */
    piece?: boolean;
}

/**
 * What the user wrote, under the identity they wore (ticket 04): their picture and a balloon, as a
 * Character's first line. Without a picture, their words in a frame drawn with a pen, at the right.
 */
export function UserLine({ identityName, text, roll = null, personaId = null, face = null, pictures = null, piece = false }: UserLineProps) {
    const root = useRef<HTMLDivElement>(null);
    const source = usePlayerPictured(personaId, pictures);
    const near = useNear(root, source !== null);
    const { colour, piece: drawing } = usePlayerSignature(personaId);
    const held = piece ? drawing : null;
    const words = (
        <p className={WORDS} lang={langOf(text)}>
            <span className={SPEAKER} lang={langOf(identityName)}>
                {identityName}:
            </span>{' '}
            {withActions(text)}
        </p>
    );
    return (
        <div ref={root} className={`flex flex-col gap-3.5 ${STORY}`}>
            {source && pictures ? (
                <>
                    <PlayerBanner source={source} face={face} name={identityName} colour={colour} placePicturePath={pictures.placePicturePath} near={near} />
                    <LineBalloon side="middle" colour={colour} piece={held} near={near}>
                        {words}
                    </LineBalloon>
                </>
            ) : (
                <div
                    className="ink-frame mt-3 min-h-[57px] max-w-full self-end pt-[13px] pr-8 pb-3.5 pl-[18px] [--frame-ink:var(--speaker-colour)] lg:max-w-[36rem]"
                    style={{ '--speaker-colour': colour } as CSSProperties}
                    data-player-frame=""
                >
                    {held && <PieceDrawing piece={held} side="right" />}
                    {words}
                </div>
            )}
            {roll && <RollLine roll={roll} />}
        </div>
    );
}

interface SpeechProps {
    part: Extract<MessagePart, { kind: 'speech' }>;
    cast: Cast;
    portraits: Portraits;
    /** Read aloud is reading this line: outlined in the Character's colour. */
    reading?: boolean;
    /** Its place in the reply, marked on it for the pictures that come late (late-pictures.tsx). */
    index: number;
    /** It is the one being written: a caret stands after its words. */
    caret?: boolean;
    /** Near the view, where what lies beside the words is drawn too. */
    near: boolean;
}

/** The end of what is written so far. It takes no width, so no word moves when it goes. */
const Caret = () => (
    <span aria-hidden="true" className="relative inline-block h-[1.1em] w-0 align-[-0.2em] after:absolute after:inset-y-0 after:left-[3px] after:w-[3px] after:bg-accent after:content-[''] motion-safe:animate-pulse-soft" />
);

/**
 * The round picture beside a line: in a Chat a tap on it opens their profile. A 44px target round 36px,
 * and no wider to the words: it lies over the picture, 4px out on each side.
 */
function SpeakerPicture({ part, cast, portraits }: Pick<SpeechProps, 'part' | 'cast' | 'portraits'>) {
    const tabStop = useContext(MessageTabStop);
    // In a Chat the cast is at hand, so the line shows its Expression (.scratch/expressions/spec.md); elsewhere
    // (the Opening preview, never judged) the Portrait.
    const character = useCastCharacter(part.characterId);
    const round = character ? linePicture(character, part.emotion).round : null;
    const portrait = round || part.characterId === null ? undefined : portraits[part.characterId];
    const openProfile = useCharacterProfile(part.characterId);
    const face =
        round && round.kind !== 'initial' ? (
            <RoundFace src={round.src} crop={round.crop} />
        ) : (
            <CharacterPortrait name={part.speakerName} colour={characterColour(part.characterId, cast)} portrait={portrait} className={AVATAR} />
        );
    return (
        <span className="absolute top-0 left-0 block size-9">
            {openProfile ? (
                <button
                    type="button"
                    className="bare-button absolute -inset-1 grid cursor-pointer place-items-center rounded-full press focus-ring"
                    aria-label={`Profile of ${part.speakerName}`}
                    tabIndex={tabStop ? undefined : -1}
                    onClick={openProfile}
                >
                    {face}
                </button>
            ) : (
                face
            )}
        </span>
    );
}

/** Who speaks: their name, which opens their profile where the Chat shows no picture that would. */
function SpeakerName({ part, id, opens }: { part: SpeechProps['part']; id: string; opens: boolean }) {
    const tabStop = useContext(MessageTabStop);
    const openProfile = useCharacterProfile(part.characterId);
    const called = useCalled(part.characterId, part.speakerName);
    const name = <span id={id}>{called}</span>;
    if (!opens || !openProfile) return name;
    return (
        <button type="button" className={SPEAKER_BUTTON} aria-label={`Profile of ${part.speakerName}`} tabIndex={tabStop ? undefined : -1} onClick={openProfile}>
            {name}
        </button>
    );
}

/** A line as a novel has it: who speaks, then the words in quotes, the actions outside them. The name and the quotes are drawn, not stored. */
function SpokenLine({ part, nameId, nameOpens = false, caret = false }: { part: SpeechProps['part']; nameId: string; nameOpens?: boolean; caret?: boolean }) {
    return (
        <p className={`${WORDS} text-text`}>
            <span className={SPEAKER}>
                <SpeakerName part={part} id={nameId} opens={nameOpens} />:
            </span>{' '}
            <span lang={langOf(part.text)}>
                {speechRuns(part.text).map((run, at) =>
                    run.kind === 'said' ? (
                        <span key={at} className="before:content-['“'] after:content-['”']">
                            {run.words.map((word, place) => (word.stress ? <em key={place}>{word.text}</em> : word.text))}
                        </span>
                    ) : run.kind === 'action' ? (
                        <em key={at} className={`text-muted ${slantOf(part.text)}`}>
                            {run.text}
                        </em>
                    ) : (
                        run.text
                    ),
                )}
            </span>
            {caret && <Caret />}
        </p>
    );
}

/** The line right under their picture. */
function BalloonSpeech({ part, cast, reading, index, caret, near, side, piece }: Omit<SpeechProps, 'portraits'> & { side: Side; piece: Piece | null }) {
    const nameId = useId();
    return (
        <LineBalloon side={side} colour={characterColour(part.characterId, cast)} piece={piece} reading={reading} near={near} role="group" aria-labelledby={nameId} aria-current={reading ? 'true' : undefined} data-line={index}>
            <SpokenLine part={part} nameId={nameId} caret={caret} />
        </LineBalloon>
    );
}

interface LaterProps extends SpeechProps {
    /** Their round picture stands at the start of the line, all its rows beside it. */
    face: boolean;
    /** The name opens their profile: the Chat shows no picture that would. */
    nameOpens: boolean;
}

/** A line with no picture above it, as novel text. */
function NovelSpeech({ part, cast, portraits, reading = false, index, face, nameOpens, caret, near }: LaterProps) {
    const nameId = useId();
    return (
        <div
            className={`relative ${MEASURE} ${face ? 'min-h-9 pl-[46px]' : ''} ${reading ? `${READING_NOW} outline-(color:--speaker-colour)` : ''}`}
            role="group"
            aria-labelledby={nameId}
            aria-current={reading ? 'true' : undefined}
            style={{ '--speaker-colour': characterColour(part.characterId, cast) } as CSSProperties}
            data-line={index}
        >
            {face && near && <SpeakerPicture part={part} cast={cast} portraits={portraits} />}
            <SpokenLine part={part} nameId={nameId} nameOpens={nameOpens} caret={caret} />
        </div>
    );
}

/** The same as a chat bubble: the name over it, the words on flat paper, as wide as they are. */
function BubbleSpeech({ part, cast, portraits, reading = false, index, face, nameOpens, caret, near }: LaterProps) {
    const nameId = useId();
    return (
        <div
            className={`relative flex ${MEASURE} flex-col items-start ${face ? 'min-h-9 pl-[46px]' : ''} ${reading ? `${READING_NOW} outline-(color:--speaker-colour)` : ''}`}
            style={{ '--speaker-colour': characterColour(part.characterId, cast) } as CSSProperties}
            role="group"
            aria-labelledby={nameId}
            aria-current={reading ? 'true' : undefined}
            data-line={index}
        >
            {face && near && <SpeakerPicture part={part} cast={cast} portraits={portraits} />}
            <p className="mt-0 mb-1 font-sans text-note leading-[1.2] font-semibold text-(--speaker-colour)">
                <SpeakerName part={part} id={nameId} opens={nameOpens} />
            </p>
            <p className="m-0 max-w-full rounded-[4px_16px_16px_16px] bg-paper px-3.5 pt-2 pb-[9px] leading-[1.6] whitespace-pre-wrap text-text [overflow-wrap:anywhere]" lang={langOf(part.text)}>
                {withActions(part.text)}
                {caret && <Caret />}
            </p>
        </div>
    );
}

interface NarrationProps {
    text: string;
    reading?: boolean;
    caret?: boolean;
}

/** Narration: upright and muted; in the Bubbles with a ≡ before it. */
function Narration({ text, reading = false, caret = false, mark }: NarrationProps & { mark: boolean }) {
    const words = (
        <>
            {text}
            {caret && <Caret />}
        </>
    );
    const outline = reading ? `${READING_NOW} outline-accent` : '';
    if (!mark) {
        return (
            <p className={`${WORDS} ${MEASURE} text-muted ${outline}`} lang={langOf(text)} aria-current={reading ? 'true' : undefined}>
                {words}
            </p>
        );
    }
    return (
        <div className={`flex items-start gap-2.5 ${MEASURE} ${outline}`} aria-current={reading ? 'true' : undefined}>
            {/* Sits on the first line of text. */}
            <svg className="mt-[9px] shrink-0 text-muted" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M2 4h12M2 8h12M2 12h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <p className={`${WORDS} min-w-0 text-muted`} lang={langOf(text)}>
                {words}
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
    /** Its lines that hold their speaker's piece, by place, joined with commas (lib/signature.ts). */
    pieces?: string;
}

/** Where Read aloud is in a Message: a part, and for narration its paragraph as split below. */
export interface ReadingNow {
    partIndex: number;
    paragraph: number | null;
}

/**
 * A Message's story text (spec: "Message rendering"; brief 2026-12-26-ink-step-2-chat), as novel text or as
 * chat bubbles: an AI Message as its parts in order, a User Message under the user's own picture.
 */
export function MessageBody({ message, cast, portraits = {}, readingNow = null, pictures = null, novel = false, pieces = '' }: MessageBodyProps) {
    if (message.kind === 'user') {
        return <UserLine identityName={message.identityName} text={message.text} roll={message.roll} personaId={message.personaId} face={message.face?.emotion ?? null} pictures={pictures} piece={pieces !== ''} />;
    }
    return <AiMessageParts parts={message.parts} cast={cast} portraits={portraits} readingNow={readingNow} pictures={pictures} novel={novel} pieces={pieces} />;
}

const NO_PARTS: MessagePart[] = [];

/** Which of a reply's lines have a picture above them (lib/speaker-banner.ts); none with `pictures` null. */
function usePicturedLines(parts: MessagePart[] | null, pictures: BannerStage | null): PicturedLines {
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
    pieces = '',
    writing = false,
}: {
    parts: MessagePart[];
    cast: Cast;
    portraits?: Portraits;
    readingNow?: ReadingNow | null;
    pictures?: BannerStage | null;
    novel?: boolean;
    pieces?: string;
    /** It is being written: a caret stands at the end. */
    writing?: boolean;
}) {
    const shown = useShownText();
    const root = useRef<HTMLDivElement>(null);
    const lines = usePicturedLines(parts, pictures);
    const small = useSmallPictures(parts, lines, root);
    // Without a picture above any line nothing is watched, and the few faces there are are drawn at once.
    const watched = lines.large.length > 0;
    const near = useNear(root, watched) || !watched;
    // A Chat with its pictures off has no faces either, and the name of a first line opens the profile; the Opening preview has them.
    const bare = useInChat() && !pictures;
    const opening = bare ? firstLines(parts, shown) : null;
    const held = pieces === '' ? [] : pieces.split(',').map(Number);
    const LaterLine = novel ? NovelSpeech : BubbleSpeech;
    return (
        <div ref={root} className={`flex flex-col gap-3.5 ${STORY}`} data-parts="">
            {parts.map((part, index) => {
                const text = shown(part.text);
                const last = writing && index === parts.length - 1;
                if (part.kind === 'narration') {
                    // One line per paragraph: the parser merges narration paragraphs into one part.
                    return text
                        .split(/\n\s*\n/)
                        .filter((paragraph) => paragraph.trim() !== '')
                        .map((paragraph, line, all) => (
                            <Narration
                                key={`${index}-${line}`}
                                text={paragraph.trim()}
                                reading={readingNow?.partIndex === index && readingNow.paragraph === line}
                                caret={last && line === all.length - 1}
                                mark={!novel}
                            />
                        ));
                }
                if (text.trim() === '') return null;
                const size = !pictures || part.characterId === null ? null : lines.large.includes(index) ? 'large' : small.includes(index) ? 'small' : null;
                const line = { part: { ...part, text }, cast, reading: readingNow?.partIndex === index, index, caret: last, near };
                const side = sideOf(castPosition(part.characterId, cast));
                return (
                    <Fragment key={index}>
                        {pictures && size ? (
                            <>
                                <SpeakerBanner
                                    again={size === 'small'}
                                    characterId={part.characterId!}
                                    name={part.speakerName}
                                    emotion={part.emotion}
                                    colour={characterColour(part.characterId, cast)}
                                    side={side}
                                    placePicturePath={pictures.placePicturePath}
                                    sprites={pictures.outfits[part.characterId!]}
                                    near={near}
                                />
                                <BalloonSpeech {...line} side={side} piece={size === 'large' && held.includes(index) ? pieceOf(cast.find((member) => member.id === part.characterId)?.signaturePiece) : null} />
                            </>
                        ) : (
                            <LaterLine {...line} portraits={portraits} face={!bare} nameOpens={opening?.has(index) ?? false} />
                        )}
                    </Fragment>
                );
            })}
        </div>
    );
}

import type { CSSProperties } from 'react';

import type { MessagePart, StageSprite } from './chat';
import { type Emotion, type FaceEmotion, type LinePicture, linePicture, outfitPicture, type PictureSource } from './expressions';
import type { PieceHolder } from './signature';
import type { PortraitCrop } from './story';

/** Whether there is any picture of a Character. An outfit is drawn from the Reference image, so it never adds one. */
export function hasPicture(character: PictureSource | null | undefined): boolean {
    return Boolean(character && (character.referenceImagePath || character.expressions.length > 0));
}

/** The picture file a line with this feeling draws: of the outfit they wear, where one is drawn, else their own. Null for none. */
export function pictureFile(character: PictureSource | null | undefined, sprites: readonly StageSprite[] | undefined, emotion: Emotion | null): string | null {
    return (outfitPicture(sprites, emotion) ?? linePicture(character, emotion)).whole;
}

/** The parts of one reply that have a picture above them, by their place in it. */
export interface PicturedLines {
    /** A Character's first line. Known while the reply is still being written. */
    large: number[];
    /** A later line of theirs in a new feeling. Known once the Judge has read the reply, about 10 seconds after it is written. */
    small: number[];
}

/**
 * Which lines of a reply have a picture above them (Shared brief 2026-12-25, "Which lines get a
 * picture"). Large: the first line of every Character who has one. Small: a later line whose feeling
 * draws another file than their last picture in this reply; two feelings that share a file would be
 * the same face twice. A neutral or untagged line adds none and is not their last picture.
 *
 * The large ones go by who speaks and the cast alone, never by a feeling: they stand while the text
 * streams, so none may come or go later. `shown` is the text as the thread shows it: a part the
 * Replace rules leave blank is not there.
 */
export function picturedLines(
    parts: readonly MessagePart[],
    shown: (text: string) => string,
    pictured: (characterId: number) => boolean,
    file: (characterId: number, emotion: Emotion | null) => string | null,
): PicturedLines {
    const last = new Map<number, string | null>();
    const lines: PicturedLines = { large: [], small: [] };
    for (const [index, part] of parts.entries()) {
        if (part.kind !== 'speech' || part.characterId === null) continue;
        const { characterId, emotion } = part;
        if (!pictured(characterId) || shown(part.text).trim() === '') continue;
        if (!last.has(characterId)) {
            last.set(characterId, file(characterId, emotion));
            lines.large.push(index);
        } else if (emotion && emotion !== 'neutral') {
            const drawn = file(characterId, emotion);
            if (drawn === null || drawn === last.get(characterId)) continue;
            last.set(characterId, drawn);
            lines.small.push(index);
        }
    }
    return lines;
}

/** What stands for the player with a face that has no picture, or with none: the same as for a Character on the Story page. */
const STANDS_IN = ['proud', 'joy'] as const;

/**
 * The player's picture above a Message of theirs (ticket 04, 2026-12-26): their Expression for its face, or
 * the nearest one; else the figure of their own picture, then the proud one, then the joy one; last, any
 * picture there is, whole. Everything else about the picture is the same whatever the face, so a face the
 * Judge gives later changes the figure alone.
 */
export function playerPicture(source: PictureSource, face: FaceEmotion | null): LinePicture {
    const line = linePicture(source, face);
    if (line.round.kind === 'expression' || line.cutout) return line;
    const drawn = STANDS_IN.find((emotion) => source.expressions.some((one) => one.emotion === emotion && one.cutoutPath));
    if (drawn) return linePicture(source, drawn);
    return line.whole || source.expressions.length === 0 ? line : linePicture(source, source.expressions[0].emotion);
}

/** Whose words a Message of the player's are, for its piece: the Role's, or that Persona's. */
const playerKey = (personaId: number | null | undefined) => (personaId === null || personaId === undefined ? 'role' : `persona-${personaId}`);

/** A Message as far as the pieces go: one stored, the line being sent, or the reply being written. */
export type ForPieces = { id: number | string } & ({ kind: 'user'; personaId?: number | null } | { kind: 'ai'; parts: readonly MessagePart[] });

/** What finds a line's piece again. A Message of the player's has one line. */
export const pieceKey = (messageId: number | string, line = 0) => `${messageId}:${line}`;

/**
 * Every line of a Chat that a piece may hold, in order: the player's Messages, and the balloon under each
 * large picture. Small pictures come late, so theirs are never counted.
 */
export function pieceHolders(messages: readonly ForPieces[], shown: (text: string) => string, pictured: (characterId: number) => boolean): PieceHolder[] {
    return messages.flatMap((message): PieceHolder[] => {
        if (message.kind === 'user') return [{ key: pieceKey(message.id), owner: playerKey(message.personaId) }];
        return picturedLines(message.parts, shown, pictured, () => null).large.map((index) => {
            const part = message.parts[index];
            return { key: pieceKey(message.id, index), owner: `character-${part.kind === 'speech' ? part.characterId : null}` };
        });
    });
}

/** The parts that are a Character's first line in the reply, where their name opens the profile while the Chat shows no pictures. */
export function firstLines(parts: readonly MessagePart[], shown: (text: string) => string): Set<number> {
    const spoken = new Set<number>();
    const lines = new Set<number>();
    for (const [index, part] of parts.entries()) {
        if (part.kind !== 'speech' || part.characterId === null || spoken.has(part.characterId) || shown(part.text).trim() === '') continue;
        spoken.add(part.characterId);
        lines.add(index);
    }
    return lines;
}

/**
 * Where a cut-out stands in the banner. The Portrait's square (fractions of the picture's width) is
 * drawn `--face` wide with its middle at `--middle` of the banner, but the whole of it never wider than
 * `--widest`; its top is `--head` down, or higher where the face would end below `--chin`. The banner sets
 * them for each side and screen width.
 */
export function cutoutPlacement({ x, y, size }: PortraitCrop): CSSProperties {
    const width = `min(var(--face) * ${1 / size}, var(--widest))`;
    return {
        width,
        left: `calc(var(--middle) - ${width} * ${x + size / 2})`,
        top: `min(var(--head), var(--chin) - ${width} * ${y + size})`,
    };
}

/**
 * Where a picture with no cut-out lies: over the whole Place, `--room` high, its face in the middle, from
 * its own top. It moves up only as far as a face that would be cut at the foot needs, and sideways
 * only as far as it still covers the Place.
 */
export function wholePlacement({ x, y, size }: PortraitCrop): CSSProperties {
    const width = `max(var(--face) * ${1 / size}, var(--wide))`;
    return {
        width,
        minHeight: '100%',
        left: `clamp(var(--wide) - ${width}, var(--wide) / 2 - ${x + size / 2} * ${width}, 0px)`,
        top: `min(0px, max(var(--room) - ${y + size} * ${width}, var(--room) / 2 - ${y + size / 2} * ${width}))`,
    };
}

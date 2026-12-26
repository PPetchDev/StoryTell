import type { CSSProperties } from 'react';

import type { MessagePart, StageSprite } from './chat';
import { type Emotion, linePicture, outfitPicture, type PictureSource } from './expressions';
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
 * drawn `--face` wide with its middle at 68% of the banner; its top is `--head` down, or higher
 * where the face would end below `--chin`. The banner sets the three for each screen width.
 */
export function cutoutPlacement({ x, y, size }: PortraitCrop): CSSProperties {
    return {
        width: `calc(var(--face) * ${1 / size})`,
        left: `calc(68cqw - var(--face) * ${(x + size / 2) / size})`,
        top: `min(var(--head), var(--chin) - var(--face) * ${(y + size) / size})`,
    };
}

/**
 * Where a picture with no cut-out lies: over the whole banner, its face in the middle, from its own
 * top. It moves up only as far as a face that would be cut at the banner's foot needs, and sideways
 * only as far as it still covers the banner.
 */
export function wholePlacement({ x, y, size }: PortraitCrop): CSSProperties {
    const width = `max(var(--face) * ${1 / size}, 100cqw)`;
    return {
        width,
        minHeight: '100%',
        left: `clamp(100cqw - ${width}, 50cqw - ${x + size / 2} * ${width}, 0px)`,
        top: `min(0px, max(var(--tall) - ${y + size} * ${width}, var(--tall) / 2 - ${y + size / 2} * ${width}))`,
    };
}

import type { CSSProperties } from 'react';

import type { MessagePart } from './chat';
import type { PictureSource } from './expressions';
import type { PortraitCrop } from './story';

/** The most banners in one reply. */
export const BANNERS_PER_REPLY = 2;

/** Whether there is any picture of a Character. An outfit is drawn from the Reference image, so it never adds one. */
export function hasPicture(character: PictureSource | null | undefined): boolean {
    return Boolean(character && (character.referenceImagePath || character.expressions.length > 0));
}

/**
 * The parts of one reply that have a banner above them: a Character's first speech, for the first
 * two Characters with a picture. It goes by who speaks and the cast alone, never by a feeling, a
 * place or whether a picture has loaded: those come late, and a banner that comes or goes moves the
 * text. `shown` is the text as the thread shows it: a part the Replace rules leave blank is not there.
 */
export function bannerParts(parts: readonly MessagePart[], shown: (text: string) => string, pictured: (characterId: number) => boolean): number[] {
    const spoken = new Set<number>();
    const banners: number[] = [];
    for (const [index, part] of parts.entries()) {
        if (banners.length === BANNERS_PER_REPLY) break;
        if (part.kind !== 'speech' || part.characterId === null || spoken.has(part.characterId)) continue;
        if (!pictured(part.characterId) || shown(part.text).trim() === '') continue;
        spoken.add(part.characterId);
        banners.push(index);
    }
    return banners;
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

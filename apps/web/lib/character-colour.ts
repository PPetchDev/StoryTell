/**
 * Character colours (spec: "Character colour"). A fixed palette per theme, each at least 4.5:1 against
 * the page background and the surface in its theme: that of the Character's Signature, else picked by
 * their position among the Story's Characters, so a Character keeps it in every Chat of the Story.
 */

import { sizedSrc } from './expressions';
import { PortraitCrop, referenceImageUrl } from './story';

/** What the cast says of one Character: who they are, and their Signature (CONTEXT.md), left out by an older API. */
export interface CastMember {
    id: number;
    signatureColour?: number | null;
    signaturePiece?: string | null;
}

/** The Story's Characters in their authored order, which picks a colour for those without one of their own. */
export type Cast = readonly CastMember[];
/**
 * The palette as tokens (globals.css: --character-1 … --character-8), so CSS and SVG both follow the
 * theme. Something that needs the colour's value (a canvas) reads it with resolvedColour.
 */
export const CHARACTER_COLOURS = [
    'var(--character-1)', // amber
    'var(--character-2)', // teal
    'var(--character-3)', // rose
    'var(--character-4)', // sky
    'var(--character-5)', // lime
    'var(--character-6)', // lilac
    'var(--character-7)', // salmon
    'var(--character-8)', // mint
] as const;

/** For a speaker with no Character link: an unknown speaker, or a Character since removed. */
export const NEUTRAL_SPEAKER_COLOUR = 'var(--character-neutral)';

/** The player's lines, where the Role's or the Persona's Signature has no colour: the only one without a hue. */
export const PLAYER_COLOUR = 'var(--character-player)';

/** The colour of an initial drawn on a Character colour. */
export const ON_CHARACTER_COLOUR = 'var(--on-character)';

/** A colour such as 'var(--character-2)' as the browser computes it now, for a canvas. */
export function resolvedColour(colour: string): string {
    const probe = document.createElement('span');
    probe.style.color = colour;
    probe.style.display = 'none';
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
}

/** What shows beside a Character's lines: their Reference image and the square of it they chose. */
export interface Portrait {
    src: string;
    crop: PortraitCrop | null;
    /** The colour behind a cut-out; left out for a picture with its own background. */
    fill?: string;
}

/**
 * A Character's round face: the picture's own cut-out on their Character colour where it has one, as a
 * thumbnail; else the picture as it is. A cut-out has its picture's shape, so the square fits both.
 */
export function roundFace(face: { imagePath: string; cutoutPath?: string | null; crop: PortraitCrop | null }, colour: string): Portrait {
    if (!face.cutoutPath) return { src: referenceImageUrl(face.imagePath), crop: face.crop };
    return { src: sizedSrc(referenceImageUrl(face.cutoutPath), 640), crop: face.crop, fill: colour };
}

/** Each Character's Portrait by Character id. */
export type Portraits = Readonly<Record<number, Portrait>>;

/** The Portraits of a Story's Characters; one without a Reference image is left out. */
export function portraitsOf(
    characters: readonly (CastMember & { referenceImagePath: string | null; referenceCutoutPath?: string | null; portraitCrop: PortraitCrop | null })[],
): Portraits {
    const portraits: Record<number, Portrait> = {};
    for (const character of characters) {
        if (character.referenceImagePath) {
            portraits[character.id] = roundFace(
                { imagePath: character.referenceImagePath, cutoutPath: character.referenceCutoutPath, crop: character.portraitCrop },
                characterColour(character.id, characters),
            );
        }
    }
    return portraits;
}

/** The token of a Signature's colour, 1 to 8; null for none or for a number there is no colour for. */
export function ownColour(colour: number | null | undefined): string | null {
    return CHARACTER_COLOURS[(colour ?? 0) - 1] ?? null;
}

/** A speaker's place in the cast, from 0; -1 for someone outside it. */
export function castPosition(characterId: number | null, cast: Cast): number {
    return characterId === null ? -1 : cast.findIndex((member) => member.id === characterId);
}

/** The colour of a speaker in a Story with this cast. */
export function characterColour(characterId: number | null, cast: Cast): string {
    const position = castPosition(characterId, cast);
    return position < 0 ? NEUTRAL_SPEAKER_COLOUR : (ownColour(cast[position].signatureColour) ?? CHARACTER_COLOURS[position % CHARACTER_COLOURS.length]);
}

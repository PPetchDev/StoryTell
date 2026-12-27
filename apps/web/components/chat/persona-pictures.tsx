'use client';

import { createContext, ReactNode, useContext, useMemo } from 'react';

import { PLAYER_COLOUR, ownColour } from '@/lib/character-colour';
import { Expression, FaceEmotion, PictureSource } from '@/lib/expressions';
import { Piece, pieceOf } from '@/lib/signature';
import type { PortraitCrop } from '@/lib/story';

interface Pictures {
    personas: Readonly<Record<number, string>>;
    role: string | null;
    /** The pictures' face squares (.scratch/your-faces/spec.md); missing uses the default. */
    personaCrops: Readonly<Record<number, PortraitCrop | null>>;
    roleCrop: PortraitCrop | null;
    /** The Role picture's stage cut-out (.scratch/role-image-cutout/spec.md); null without one. */
    roleCutout: string | null;
    /** The Expressions of the Personas that have any (.scratch/your-faces/spec.md). */
    personaFaces: Readonly<Record<number, Expression[]>>;
    roleFaces: Expression[];
    /** Their Signatures (CONTEXT.md); a Persona without one is left out, and never has the Role's. */
    roleSignature: Signature;
    personaSignatures: Readonly<Record<number, Signature>>;
}

interface Signature {
    signatureColour: number | null;
    signaturePiece: string | null;
}

const NO_SIGNATURE: Signature = { signatureColour: null, signaturePiece: null };

/** The pictures of the Personas a Chat shows, by Persona id (CONTEXT.md, "Persona image"), and the Role's (.scratch/role-image/spec.md); with their Expressions. */
const PersonaPicturesContext = createContext<Pictures>({ personas: {}, role: null, personaCrops: {}, roleCrop: null, roleCutout: null, personaFaces: {}, roleFaces: [], roleSignature: NO_SIGNATURE, personaSignatures: {} });

/**
 * Gives the user's lines in a Chat their Persona's picture (.scratch/persona-image/spec.md): the
 * Chat names the pictures of the Personas it shows, and each line looks its own up; a line written
 * as the Role shows the Role's picture. Outside a Chat, or without one, the initial shows. A line
 * with a face shows that face's Expression when the Role or Persona has it (.scratch/your-faces/spec.md).
 */
export function PersonaPictures({
    images,
    roleImage = null,
    roleCrop = null,
    roleCutout = null,
    faces = [],
    roleFaces = [],
    roleSignature = NO_SIGNATURE,
    signatures = [],
    children,
}: {
    images: ReadonlyArray<{ personaId: number; imagePath: string; crop?: PortraitCrop | null }>;
    roleImage?: string | null;
    roleCrop?: PortraitCrop | null;
    roleCutout?: string | null;
    faces?: ReadonlyArray<{ personaId: number; expressions: Expression[] }>;
    roleFaces?: Expression[];
    roleSignature?: Signature;
    signatures?: ReadonlyArray<{ personaId: number } & Signature>;
    children: ReactNode;
}) {
    // The lists' text, so a re-read Chat with the same pictures redraws nothing.
    const key = JSON.stringify([images, faces, roleFaces, roleCrop, roleSignature, signatures]);
    const value = useMemo(() => {
        const [pictures, personaFaces, role, square, own, worn] = JSON.parse(key) as [
            Array<{ personaId: number; imagePath: string; crop?: PortraitCrop | null }>,
            Array<{ personaId: number; expressions: Expression[] }>,
            Expression[],
            PortraitCrop | null,
            Signature,
            Array<{ personaId: number } & Signature>,
        ];
        return {
            personas: Object.fromEntries(pictures.map((image) => [image.personaId, image.imagePath])),
            role: roleImage,
            personaCrops: Object.fromEntries(pictures.map((image) => [image.personaId, image.crop ?? null])),
            roleCrop: square,
            roleCutout,
            personaFaces: Object.fromEntries(personaFaces.map((entry) => [entry.personaId, entry.expressions])),
            roleFaces: role,
            roleSignature: own,
            personaSignatures: Object.fromEntries(worn.map((entry) => [entry.personaId, entry])),
        };
    }, [key, roleImage, roleCutout]);
    return <PersonaPicturesContext.Provider value={value}>{children}</PersonaPicturesContext.Provider>;
}

/** The picture of the Persona a line was written as, or the Role's for a line written as the Role, as a path under `/api/images/`; null without one. */
export function usePersonaPicture(personaId: number | null | undefined): string | null {
    const pictures = useContext(PersonaPicturesContext);
    return personaId === null || personaId === undefined ? pictures.role : (pictures.personas[personaId] ?? null);
}

/** The Role picture's stage cut-out for a line written as the Role (.scratch/role-image-cutout/spec.md); null for a Persona's line or without one. */
export function useRoleCutout(personaId: number | null | undefined): string | null {
    const pictures = useContext(PersonaPicturesContext);
    return personaId === null || personaId === undefined ? pictures.roleCutout : null;
}

/** The face square of the picture a line was written as (.scratch/your-faces/spec.md); null uses the default. */
export function usePersonaPictureCrop(personaId: number | null | undefined): PortraitCrop | null {
    const pictures = useContext(PersonaPicturesContext);
    return personaId === null || personaId === undefined ? pictures.roleCrop : (pictures.personaCrops[personaId] ?? null);
}

/** The Expressions of the Role (null) or a Persona, as the Chat answered them (.scratch/your-faces/spec.md). */
export function useYourFaces(personaId: number | null | undefined): Expression[] {
    const pictures = useContext(PersonaPicturesContext);
    return personaId === null || personaId === undefined ? pictures.roleFaces : (pictures.personaFaces[personaId] ?? []);
}

/** The Expression of one face of the Role or a Persona; null when it has none. */
export function useYourFace(personaId: number | null | undefined, emotion: FaceEmotion | null | undefined): Expression | null {
    const faces = useYourFaces(personaId);
    return emotion ? (faces.find((face) => face.emotion === emotion) ?? null) : null;
}

/** What the pictures of a line's writer are made from, the Role's or that Persona's, as a Character's are (lib/speaker-banner.ts). */
export function usePlayerSource(personaId: number | null | undefined): PictureSource {
    const referenceImagePath = usePersonaPicture(personaId);
    const referenceCutoutPath = useRoleCutout(personaId);
    const portraitCrop = usePersonaPictureCrop(personaId);
    const expressions = useYourFaces(personaId);
    return { referenceImagePath, referenceCutoutPath, portraitCrop, expressions };
}

/** Whether the Role (null) or a Persona has any picture, asked for many lines at once. */
export function usePlayerPictures(): (personaId: number | null | undefined) => boolean {
    const pictures = useContext(PersonaPicturesContext);
    return (id) => (id === null || id === undefined ? pictures.role !== null || pictures.roleFaces.length > 0 : id in pictures.personas || (pictures.personaFaces[id]?.length ?? 0) > 0);
}

/** The colour and the piece of a line's writer. */
export function usePlayerSignature(personaId: number | null | undefined): { colour: string; piece: Piece | null } {
    const pictures = useContext(PersonaPicturesContext);
    const { signatureColour, signaturePiece } = personaId === null || personaId === undefined ? pictures.roleSignature : (pictures.personaSignatures[personaId] ?? NO_SIGNATURE);
    return { colour: ownColour(signatureColour) ?? PLAYER_COLOUR, piece: pieceOf(signaturePiece) };
}

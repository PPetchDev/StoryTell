import type { PersonaEntity } from '../../model/persona/entities/persona.entity.js';
import type { RoleEntity } from '../../model/story/entities/role.entity.js';

/**
 * The player's Signatures as a Chat answers them (.scratch/ink-look/issues/03-signature-of-the-player-api.md).
 * In a file of its own, so the Chat's service, where prompts begin, never names one.
 */
export interface PlayerSignatures {
    /** The Role's, for the lines written as the Role; null for none. */
    roleSignatureColour: number | null;
    roleSignaturePiece: string | null;
    /** Those of the Personas in this Chat that have a colour or a piece, with a picture or without. */
    personaSignatures: Array<{ personaId: number; signatureColour: number | null; signaturePiece: string | null }>;
}

/** `inChat` holds the worn Persona and those the Chat's Messages were written as. */
export function playerSignatures(role: RoleEntity, personas: PersonaEntity[], inChat: Set<number | null>): PlayerSignatures {
    return {
        roleSignatureColour: role.signatureColour ?? null,
        roleSignaturePiece: role.signaturePiece ?? null,
        personaSignatures: personas.flatMap(({ id, signatureColour, signaturePiece }) =>
            inChat.has(id) && (signatureColour || signaturePiece) ? [{ personaId: id, signatureColour: signatureColour ?? null, signaturePiece: signaturePiece ?? null }] : [],
        ),
    };
}

import { ApiProperty } from '@nestjs/swagger';

import type { PersonaResponse } from '../../../model/persona/entities/persona.entity.js';
import { SIGNATURE_COLOURS } from '../../../model/story/entities/character.entity.js';
import { ExpressionDTO, PortraitCropDTO } from '../../story/dto/story.response.dto.js';

export class PersonaResponseBodyDTO implements PersonaResponse {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty({ description: 'May be empty.' })
    description: string;

    @ApiProperty({ type: String, nullable: true, description: 'Its picture, served by `GET /api/images/{path}`; null without one.' })
    imagePath: string | null;

    @ApiProperty({ type: () => PortraitCropDTO, nullable: true, description: "Its picture's face square (.scratch/your-faces/spec.md); null uses the default." })
    imageCrop: PortraitCropDTO | null;

    @ApiProperty({ type: [ExpressionDTO], description: 'Its Expressions, drawn from its picture or uploaded (.scratch/your-faces/spec.md); empty without.' })
    expressions: ExpressionDTO[];

    @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: SIGNATURE_COLOURS, description: "Its Signature's colour (.scratch/ink-look/spec.md); null for none." })
    signatureColour: number | null;

    @ApiProperty({ type: String, nullable: true, description: "Its Signature's piece, a key of the web's drawings; null for none." })
    signaturePiece: string | null;

    @ApiProperty({ description: 'ISO 8601.' })
    createdAt: string;

    @ApiProperty({ description: 'ISO 8601.' })
    updatedAt: string;
}

export class ListPersonasResponseBodyDTO {
    @ApiProperty({ type: [PersonaResponseBodyDTO], description: 'Oldest first.' })
    personas: PersonaResponseBodyDTO[];
}

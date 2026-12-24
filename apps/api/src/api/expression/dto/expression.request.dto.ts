import { ApiProperty } from '@nestjs/swagger';

/** Swagger's picture of the multipart upload. */
export class UploadExpressionRequestBodyDTO {
    @ApiProperty({ type: 'string', format: 'binary', description: 'A PNG, JPEG or WebP picture, at most 15 MB.' })
    image: unknown;
}

/** Swagger's picture of the multipart frames upload (.scratch/living-stage/spec.md): eyes, mouth, or both. */
export class SetExpressionFramesRequestBodyDTO {
    @ApiProperty({ type: 'string', format: 'binary', required: false, description: 'The blink patch: a see-through PNG or WebP. Send this, `mouth`, or both.' })
    eyes?: unknown;

    @ApiProperty({ type: 'string', format: 'binary', required: false, description: 'The other mouth patch: a see-through PNG or WebP. Send this, `eyes`, or both.' })
    mouth?: unknown;

    @ApiProperty({
        type: 'string',
        description: 'JSON `{ "x", "y", "w", "h" }` in fractions of the cut-out\'s width and height, both patches filling it.',
        example: '{"x":0.3,"y":0.2,"w":0.4,"h":0.2}',
    })
    box: unknown;
}

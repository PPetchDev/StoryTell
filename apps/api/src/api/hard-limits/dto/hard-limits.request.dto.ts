import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

import { HARD_LIMITS_MAX } from '../../../model/account/entities/account.entity.js';

export class HardLimitsRequestBodyDTO {
    @ApiProperty({
        maxLength: HARD_LIMITS_MAX,
        description:
            "The Account's Hard limits: what the Narrator must never write, in every Story the Account owns. The cap is on the text as sent; it is trimmed when saved, and blank means none.",
        example: "Never write a character's death.",
    })
    @IsString()
    @MaxLength(HARD_LIMITS_MAX)
    text: string;
}

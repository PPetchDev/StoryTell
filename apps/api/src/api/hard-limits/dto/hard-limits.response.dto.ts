import { ApiProperty } from '@nestjs/swagger';

export class HardLimitsResponseBodyDTO {
    @ApiProperty({ description: "The current Account's Hard limits, trimmed; empty when none." })
    hardLimits: string;
}

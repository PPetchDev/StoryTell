import { RepairKind } from '../../../model/reply-record/entities/repair-record.entity.js';
import type { RepairCount } from '../../../model/reply-record/reply-record.service.js';
import { ApiProperty } from '@nestjs/swagger';

import { MonthlyCapUsage, PoolUsage, UsageSummary } from '../../../manager/usage/usage.service.js';

import type { KindSpend, NamedSpend, PromptCacheSpend } from '../../../model/usage-record/usage-record.service.js';
import type { CallKind } from '../../../service/model-gateway/model-gateway.js';

/** Every call kind, for the docs; a Record so a new kind fails the typecheck until it is listed. */
export const CALL_KINDS = Object.keys({
    turn: true,
    judge: true,
    memory_extraction: true,
    story_draft: true,
    field_rewrite: true,
    story_assistant: true,
    snapshot_prompt: true,
    suggested_replies: true,
    story_summary: true,
    chapter_summary: true,
    previously_on: true,
    lore_suggestions: true,
    book_chapter: true,
    write_for_me: true,
    thai_reading: true,
    dub_translation: true,
    diary_entry: true,
    character_thought: true,
    scene_note: true,
    reply_check: true,
    reply_rewrite: true,
    speech_repair: true,
    speech_repair_fallback: true,
    reach_out: true,
    bond_stretch: true,
    meanwhile: true,
    scene_decision: true,
    snapshot_image: true,
    reference_image: true,
    expression_image: true,
    image_cutout: true,
    place_picture: true,
    outfit_sprite: true,
    wardrobe_reference: true,
    document_embedding: true,
    document_search: true,
    memory_embedding: true,
    context_search: true,
    dictation: true,
    read_aloud: true,
    voice_preview: true,
} satisfies Record<CallKind, true>);

export class KindSpendDTO implements KindSpend {
    @ApiProperty({ enum: CALL_KINDS, description: 'The call kind the usage records were written under.' })
    kind: CallKind;

    @ApiProperty({ description: "This month's spend on calls of this kind, in USD." })
    spentUsd: number;

    @ApiProperty({ description: 'How many calls of this kind the pool served this month.' })
    calls: number;
}

export class PromptCacheSpendDTO implements PromptCacheSpend {
    @ApiProperty({ description: "This month's prompt tokens, over the calls whose host reported its prompt cache." })
    promptTokens: number;

    @ApiProperty({ description: 'Of those prompt tokens, how many the host read from its cache (billed at a lower price).' })
    cachedTokens: number;
}

export class NamedSpendDTO implements NamedSpend {
    @ApiProperty({ description: "The model's own name (as Settings and usage records carry it), or the host's.", example: 'deepseek-v4-pro' })
    name: string;

    @ApiProperty({ description: "This month's spend on it, in USD." })
    spentUsd: number;

    @ApiProperty({ description: 'How many calls it served this month.' })
    calls: number;

    @ApiProperty({ type: PromptCacheSpendDTO, nullable: true, description: 'Its prompt cache over the calls that reported one; null when none did.' })
    cache: PromptCacheSpendDTO | null;
}

export class WeeklyAllowanceDTO {
    @ApiProperty({ description: 'The subscription host it belongs to (nanogpt).' })
    host: string;

    @ApiProperty({ description: 'Input tokens used this week.' })
    usedTokens: number;

    @ApiProperty({ description: 'Input tokens the week includes.' })
    limitTokens: number;

    @ApiProperty({ description: 'When it resets, ISO 8601.' })
    resetAt: string;

    @ApiProperty({ description: 'True when it is used up or cannot serve a call: text then runs on the next host, which costs credit.' })
    usedUp: boolean;
}

export class PoolUsageDTO implements PoolUsage {
    @ApiProperty({ description: "This month's spend for the pool, the sum of its usage records, in USD." })
    spentUsd: number;

    @ApiProperty({ description: 'How many model calls the pool served this month.' })
    calls: number;

    @ApiProperty({
        type: [KindSpendDTO],
        description: "This month's spend per call kind, most spent first. Kinds with no calls this month are left out.",
    })
    byKind: KindSpendDTO[];

    @ApiProperty({
        description: 'Remaining credit read from the provider, in USD. Null when it cannot be read.',
        nullable: true,
        type: Number,
    })
    remainingUsd: number | null;

    @ApiProperty({ description: 'What the pool holds when topped up (Settings), in USD.' })
    capUsd: number;

    @ApiProperty({ description: 'The low-credit threshold (Settings), percent of the cap.' })
    lowCreditPercent: number;

    @ApiProperty({ description: 'True when remaining credit is known and at or below the threshold.' })
    lowCredit: boolean;

    @ApiProperty({
        description: 'The text pool: the host of the text chain serving now (nanogpt, kyrune, openrouter, venice or free). Null for the image pool, or when unknown.',
        nullable: true,
        type: String,
    })
    host: string | null;

    @ApiProperty({
        type: WeeklyAllowanceDTO,
        nullable: true,
        description: "The text pool: a subscription host's Weekly allowance, also while it is used up. The Owner's only; null otherwise.",
    })
    weeklyAllowance: WeeklyAllowanceDTO | null;

    @ApiProperty({
        type: PromptCacheSpendDTO,
        nullable: true,
        description: "This month's prompt cache over the calls whose host reported it. Null while none did, and for the image pool.",
    })
    cache: PromptCacheSpendDTO | null;

    @ApiProperty({ type: [NamedSpendDTO], description: "This month's spend per model, most spent first. The Owner's only: empty for a Member." })
    byModel: NamedSpendDTO[];

    @ApiProperty({ type: [NamedSpendDTO], description: "This month's spend per host, most spent first. The Owner's only: empty for a Member." })
    byHost: NamedSpendDTO[];
}

export class UsagePoolsDTO {
    @ApiProperty({ description: 'The text pool, on the host of the text chain serving now.', type: PoolUsageDTO })
    text: PoolUsageDTO;

    @ApiProperty({ description: 'The Venice image pool.', type: PoolUsageDTO })
    image: PoolUsageDTO;
}

export class MonthlyCapUsageDTO implements MonthlyCapUsage {
    @ApiProperty({ description: 'The Member\'s Monthly cap in USD.' })
    capUsd: number;

    @ApiProperty({ description: 'Spent since the first of this month, UTC.' })
    spentUsd: number;

    @ApiProperty({ description: 'Whether new sends and pictures are refused until the month turns.' })
    reached: boolean;
}

export class RepairCountDTO implements RepairCount {
    @ApiProperty({ description: 'What was done to the reply.', enum: RepairKind, example: RepairKind.Line })
    kind: RepairKind;

    @ApiProperty({ description: 'The play model that wrote the reply; null for a Member, whose counts are of every model together.', example: 'glm-5.3', nullable: true, type: String })
    model: string | null;

    @ApiProperty({ description: 'Repairs made.', example: 12 })
    made: number;

    @ApiProperty({ description: 'Repairs weighed and not made: a guard refused them, or nothing could be placed.', example: 3 })
    refused: number;
}

export class UsageResponseBodyDTO implements UsageSummary {
    @ApiProperty({ description: 'The month the spend covers, as YYYY-MM.', example: '2026-11' })
    month: string;

    @ApiProperty({
        description: "Spend, remaining credit and the low-credit state per pool. A Member sees only their own spend, and no remaining credit.",
        type: UsagePoolsDTO,
    })
    pools: UsagePoolsDTO;

    @ApiProperty({ description: "A Member's Monthly cap; null for the Owner (.scratch/accounts/spec.md).", type: MonthlyCapUsageDTO, nullable: true })
    monthlyCap: MonthlyCapUsageDTO | null;

    @ApiProperty({
        description: "This month's repairs to replies, by kind and play model: how many the app made, and how many it weighed and refused. The Owner sees everyone's, a Member their own.",
        type: () => [RepairCountDTO],
    })
    repairs: RepairCountDTO[];
}

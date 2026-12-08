import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

import { decimalColumn } from '../../../store/db/decimal.js';

import { ImageRoutes, routesOf } from '../../../service/model-gateway/image-routes.js';
import type { PlayProviderId } from '../../../service/model-gateway/play-providers.js';

import type { PlayModel, PlaySamplers, SnapshotModel, SnapshotSize } from '../../../service/model-gateway/model-gateway.js';

/**
 * How far a Snapshot may go (Settings). At 16+ it is fanservice at most, as in a game rated 16+,
 * unless the story at that moment is nude or sexual; at 18+ nothing holds it back.
 */
export const PICTURE_RATINGS = ['16+', '18+'] as const;
export type PictureRating = (typeof PICTURE_RATINGS)[number];

/** The one Settings row, as the API returns it. */
export interface SettingsResponse {
    /** The built-in play model; played while `playProvider` is `builtin`. */
    playModel: PlayModel;
    /** Where the play model is chosen from (.scratch/task-model-routes/spec.md, "Text"). */
    playProvider: PlayProviderId;
    /** The model from NanoGPT's subscription list played while `playProvider` is `nanogpt`; null until one is chosen. */
    nanoGptPlayModel: string | null;
    /** The Snapshot model of before routes, kept readable for one release; Snapshot's route is `imageRoutes.snapshot`. */
    imageModel: SnapshotModel;
    /**
     * Each image slot's provider and model (.scratch/task-model-routes/spec.md); null is "Same as
     * Snapshot". Snapshot is never null.
     */
    imageRoutes: ImageRoutes;
    /** How large Snapshots are drawn; 2K only for a model offered at 2K. */
    snapshotSize: SnapshotSize;
    /** How far a Snapshot may go: 16+ unless the Owner chooses 18+. */
    pictureRating: PictureRating;
    /** Warn when a pool's remaining credit falls below this share of its cap. */
    textLowCreditPercent: number;
    imageLowCreditPercent: number;
    /** What each prepaid pool holds when topped up; the base the percent is taken of. */
    textCreditCapUsd: number;
    imageCreditCapUsd: number;
    /** Sampling per play model: only the values that are set; a model with none has no key. */
    samplers: PlaySamplers;
    updatedAt: string;
}

export const SETTINGS_ROW_ID = 1;

// One row per app (spec: "Settings (one per app)"), always id 1. The migration inserts it.
@Entity('settings')
export class SettingsEntity {
    @PrimaryColumn({ type: 'integer' })
    id: number;

    @Column({ name: 'play_model', type: 'text' })
    playModel: PlayModel;

    @Column({ name: 'play_provider', type: 'text', default: 'builtin' })
    playProvider: PlayProviderId;

    @Column({ name: 'nanogpt_play_model', type: 'text', nullable: true })
    nanoGptPlayModel: string | null;

    @Column({ name: 'image_model', type: 'text' })
    imageModel: SnapshotModel;

    @Column({ name: 'snapshot_size', type: 'text' })
    snapshotSize: SnapshotSize;

    @Column({ name: 'picture_rating', type: 'text' })
    pictureRating: PictureRating;

    @Column({ name: 'text_low_credit_percent', type: 'integer' })
    textLowCreditPercent: number;

    @Column({ name: 'image_low_credit_percent', type: 'integer' })
    imageLowCreditPercent: number;

    @Column({ name: 'text_credit_cap_usd', ...decimalColumn(10, 2) })
    textCreditCapUsd: number;

    @Column({ name: 'image_credit_cap_usd', ...decimalColumn(10, 2) })
    imageCreditCapUsd: number;

    @Column({ type: 'jsonb', default: () => "'{}'" })
    samplers: PlaySamplers;

    /** As stored: a slot never stored draws where it did before routes (routesOf). */
    @Column({ name: 'image_routes', type: 'jsonb', default: () => "'{}'" })
    imageRoutes: Partial<ImageRoutes>;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt: Date;

    toResponse(): SettingsResponse {
        return {
            playModel: this.playModel,
            playProvider: this.playProvider,
            nanoGptPlayModel: this.nanoGptPlayModel,
            imageModel: this.imageModel,
            imageRoutes: routesOf(this.imageRoutes, this.imageModel),
            snapshotSize: this.snapshotSize,
            pictureRating: this.pictureRating,
            textLowCreditPercent: this.textLowCreditPercent,
            imageLowCreditPercent: this.imageLowCreditPercent,
            textCreditCapUsd: this.textCreditCapUsd,
            imageCreditCapUsd: this.imageCreditCapUsd,
            samplers: this.samplers,
            updatedAt: this.updatedAt.toISOString(),
        };
    }
}

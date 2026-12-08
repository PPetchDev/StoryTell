import { BadRequestException, Injectable } from '@nestjs/common';

import { AlibabaNotSetUpError, ImageProviderNotSetUpError, ImageRouteRefusedError, SnapshotSizeNotOfferedError } from '../../errors/image.errors.js';
import { PlayModelRefusedError, PlayProviderNotSetUpError, SamplerNotOfferedError } from '../../errors/model-gateway.errors.js';
import { MIN_PLAY_CONTEXT_TOKENS, NANOGPT_PLAY_SAMPLERS } from '../../service/model-gateway/play-providers.js';
import {
    ALIBABA_SNAPSHOT_MODEL,
    isPlayModel,
    ModelGateway,
    PLAY_MODEL_CATALOGUE,
    PlayModel,
    SamplerParam,
    SNAPSHOT_MODELS,
    SnapshotModel,
    snapshotSizesOf,
} from '../../service/model-gateway/model-gateway.js';
import {
    IMAGE_PROVIDER_LABELS,
    IMAGE_SLOTS,
    ImageModelOffer,
    ImageProviderOffer,
    ImageRoute,
    ImageRoutes,
    ImageSlot,
    MODELSCOPE_MODEL_ID,
    modelScopeOffer,
    routesOf,
    SLOTS_NEEDING_REFERENCE,
    snapshotRouteOf,
} from '../../service/model-gateway/image-routes.js';
import { SettingsEntity, SettingsResponse } from '../../model/settings/entities/settings.entity.js';
import { SamplersPatch, SettingsModelService, SettingsPatch } from '../../model/settings/settings.service.js';

/** What Settings call each slot, in refusals. */
const SLOT_WORDS: Record<ImageSlot, string> = {
    snapshot: 'Snapshots',
    expression: 'Expressions',
    place: 'Place pictures',
    outfit_sprite: 'outfit sprites',
    wardrobe: 'Wardrobe pictures',
};

/** A Settings change: `imageRoutes` names only the slots that change, each a route or null for "Same as Snapshot". */
export type SettingsUpdate = Omit<SettingsPatch, 'imageRoutes'> & { imageRoutes?: Partial<ImageRoutes> };

@Injectable()
export class SettingsManagerService {
    constructor(
        private readonly settingsModel: SettingsModelService,
        private readonly gateway: ModelGateway,
    ) {}

    async getSettings(): Promise<SettingsResponse> {
        return (await this.settingsModel.get()).toResponse();
    }

    /**
     * A Snapshot size asked for must be one the Snapshot model is offered at. A model change
     * alone, to one without the current size, goes back to 1K. The Alibaba model is refused where no
     * Alibaba key is set, as Settings does not offer it there.
     *
     * Image routes (.scratch/task-model-routes/spec.md): each slot sent must name a provider whose
     * key is set and a model it offers (any `owner/name` id on ModelScope); the slots that edit a
     * picture take only a model that edits. A route left as it was saved is always taken, so a
     * model a provider no longer lists keeps working. The Snapshot route and `imageModel` follow
     * each other: one of the Snapshot models of before sets `imageModel`, and `imageModel` sent alone
     * sets the Snapshot route.
     */
    async updateSettings(patch: SettingsUpdate): Promise<SettingsResponse> {
        if (patch.imageModel === ALIBABA_SNAPSHOT_MODEL && !this.gateway.alibabaAvailable()) throw new AlibabaNotSetUpError();
        const current = await this.settingsModel.get();
        const { imageRoutes: routesPatch, ...rest } = patch;
        // A request body arrives as a DTO instance whose fields not sent are there as undefined;
        // saved as they are, they would blank those fields in the answer.
        const next = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)) as SettingsPatch;
        await this.checkPlayChoice(patch, current);

        if (routesPatch !== undefined || patch.imageModel !== undefined) {
            const saved = routesOf(current.imageRoutes, current.imageModel);
            const routes: ImageRoutes = { ...saved };
            let offers: ImageProviderOffer[] | undefined;
            for (const slot of IMAGE_SLOTS) {
                const wanted = routesPatch?.[slot];
                if (wanted === undefined) continue;
                if (wanted === null) {
                    if (slot === 'snapshot') throw new ImageRouteRefusedError('Snapshots need a provider and a model of their own.');
                    routes[slot] = null;
                    continue;
                }
                if (!sameRoute(wanted, saved[slot])) {
                    offers ??= await this.gateway.imageProviders();
                    this.checkRoute(slot, wanted, offers);
                }
                routes[slot] = { provider: wanted.provider, model: wanted.model };
            }

            const snapshotSent = routesPatch?.snapshot;
            if (snapshotSent) {
                const model = snapshotModelOf(snapshotSent);
                if (model) next.imageModel = model;
            } else if (patch.imageModel !== undefined) {
                routes.snapshot = snapshotRouteOf(patch.imageModel);
            }
            next.imageRoutes = routes;
        }

        const imageModel = next.imageModel ?? current.imageModel;
        const sizes = snapshotSizesOf(imageModel);
        if (patch.snapshotSize !== undefined) {
            if (!sizes.includes(patch.snapshotSize)) throw new SnapshotSizeNotOfferedError(imageModel, patch.snapshotSize);
        } else if (!sizes.includes(current.snapshotSize)) {
            next.snapshotSize = sizes[0];
        }
        return (await this.settingsModel.update(next)).toResponse();
    }

    /**
     * Sets or resets one play model's Sampling: a built-in one, or the NanoGPT model chosen, by its id.
     * A value for a parameter the model is not offered is refused (a NanoGPT model is offered
     * Temperature and Top-p only); resetting one (null) is always allowed, so "Reset to defaults" can
     * send all four for any model.
     */
    async updateSamplers(model: PlayModel | string, patch: SamplersPatch): Promise<SettingsResponse> {
        let name: string;
        let offered: readonly SamplerParam[];
        if (isPlayModel(model)) {
            ({ name, samplers: offered } = PLAY_MODEL_CATALOGUE[model]);
        } else {
            const current = await this.settingsModel.get();
            // A path that names no model this takes stays a bad request, as before NanoGPT's ids came in.
            if (model !== current.nanoGptPlayModel) throw new BadRequestException(`${model} is neither a built-in play model nor the NanoGPT model chosen.`);
            name = model;
            offered = NANOGPT_PLAY_SAMPLERS;
        }
        for (const [param, value] of Object.entries(patch) as Array<[SamplerParam, number | null | undefined]>) {
            if (typeof value === 'number' && !offered.includes(param)) {
                throw new SamplerNotOfferedError(name, param);
            }
        }
        return (await this.settingsModel.updateSamplers(model, patch)).toResponse();
    }

    /**
     * The play provider and NanoGPT model (.scratch/task-model-routes/spec.md, "Text"). Choosing NanoGPT,
     * or a new model on it, needs NanoGPT set up here; a new model must be on the subscription list with
     * the context a turn needs. NanoGPT stays chosen only with a model. A choice left as saved is always
     * taken, so a model that has left the list can still be saved alongside other changes (it plays
     * as the default model until another is chosen).
     */
    private async checkPlayChoice(patch: SettingsUpdate, current: SettingsEntity): Promise<void> {
        const sent = patch.nanoGptPlayModel;
        const newModel = typeof sent === 'string' && sent !== current.nanoGptPlayModel;
        const toNanoGpt = patch.playProvider === 'nanogpt' && current.playProvider !== 'nanogpt';
        if ((toNanoGpt || newModel) && !this.gateway.playProviderAvailable('nanogpt')) throw new PlayProviderNotSetUpError();
        if (newModel) {
            const list = await this.gateway.nanoGptPlayModels();
            const model = list.models.find((listed) => listed.id === sent);
            if (!model) {
                throw new PlayModelRefusedError(
                    list.models.length === 0 ? "NanoGPT's model list could not be read just now. Try again in a few minutes." : `The NanoGPT subscription does not list ${sent}.`,
                );
            }
            if (!model.fitsTurns) {
                throw new PlayModelRefusedError(
                    `${model.name} reads ${model.contextLength.toLocaleString('en-US')} tokens at most, too few for a turn (it needs ${MIN_PLAY_CONTEXT_TOKENS.toLocaleString('en-US')}).`,
                );
            }
        }
        const provider = patch.playProvider ?? current.playProvider;
        const model = sent !== undefined ? sent : current.nanoGptPlayModel;
        if (provider === 'nanogpt' && !model) throw new PlayModelRefusedError('Choose a model from the NanoGPT subscription to play with it.');
    }

    /** A newly chosen route: its provider set up here, its model offered, and able to draw what the slot draws. */
    private checkRoute(slot: ImageSlot, route: ImageRoute, offers: ImageProviderOffer[]): void {
        const provider = offers.find((offer) => offer.id === route.provider);
        if (!provider || !provider.available) {
            throw route.provider === 'alibaba' ? new AlibabaNotSetUpError() : new ImageProviderNotSetUpError(IMAGE_PROVIDER_LABELS[route.provider]);
        }
        const offer: ImageModelOffer | undefined =
            provider.models.find((model) => model.id === route.model) ??
            (route.provider === 'modelscope' && MODELSCOPE_MODEL_ID.test(route.model) ? modelScopeOffer(route.model) : undefined);
        if (!offer) throw new ImageRouteRefusedError(`${provider.label} does not offer ${route.model}.`);
        if (SLOTS_NEEDING_REFERENCE.includes(slot) && !offer.takesReference) {
            throw new ImageRouteRefusedError(`${offer.label} draws from text alone, so it cannot draw ${SLOT_WORDS[slot]}, which edit a picture.`);
        }
        if (offer.onlyOn && !offer.onlyOn.includes(slot)) {
            throw new ImageRouteRefusedError(`${offer.label} is offered for ${offer.onlyOn.map((only) => SLOT_WORDS[only]).join(' and ')} only.`);
        }
    }
}

function sameRoute(a: ImageRoute, b: ImageRoute | null): boolean {
    return b !== null && a.provider === b.provider && a.model === b.model;
}

/** The Snapshot model of before a Snapshot route names, if it names one. */
function snapshotModelOf(route: ImageRoute): SnapshotModel | undefined {
    if (route.provider === 'alibaba' && route.model === ALIBABA_SNAPSHOT_MODEL) return ALIBABA_SNAPSHOT_MODEL;
    if (route.provider === 'venice' && route.model !== ALIBABA_SNAPSHOT_MODEL && (SNAPSHOT_MODELS as readonly string[]).includes(route.model)) {
        return route.model as SnapshotModel;
    }
    return undefined;
}

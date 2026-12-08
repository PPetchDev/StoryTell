import { Logger } from '@nestjs/common';

import {
    ALIBABA_OFFERS,
    IMAGE_PROVIDER_LABELS,
    IMAGE_PROVIDERS,
    ImageModelOffer,
    ImageProviderId,
    ImageProviderOffer,
    MODELSCOPE_OFFERS,
    NANOGPT_FIXED_OFFERS,
    VENICE_FIXED_OFFERS,
    venicePriceNote,
} from '../image-routes.js';
import { MAX_REFERENCE_IMAGES } from '../model-gateway.js';
import { ImageModelSpec } from './model-table.js';
import { NanoGptImageClient, NanoGptImageModel } from './nanogpt-image-client.js';
import { VeniceClient } from './venice-client.js';

/** A fetched list is read again after an hour, or after five minutes when the last read failed. */
export const CATALOGUE_TTL_MS = 60 * 60 * 1000;
const FAILED_RETRY_MS = 5 * 60 * 1000;
/** Every Snapshot and Expression is drawn 2:3, so a Venice model must list it (or list no ratios). */
const ASPECT_RATIO = '2:3';

/** One Venice edit model taken from its list, with the text-to-image sibling a call without pictures goes to. */
export interface VeniceListedModel {
    offer: ImageModelOffer;
    edit: ImageModelSpec;
    /** Its `-edit`-less sibling under `?type=image`. */
    text: ImageModelSpec;
}

interface Fetched<T> {
    at: number;
    failed: boolean;
    value: T;
}

/**
 * The image models Settings offers per provider (.scratch/task-model-routes/spec.md): Venice's and
 * NanoGPT's are read from their lists (free) and kept an hour; Alibaba's and ModelScope's are fixed.
 * A list that cannot be read leaves the fixed one in its place, marked `listFailed`.
 */
export class ImageCatalogue {
    private readonly logger = new Logger(ImageCatalogue.name);
    private venice: Fetched<Map<string, VeniceListedModel>> | undefined;
    private veniceLoading: Promise<void> | undefined;
    private nanoGpt: Fetched<Map<string, NanoGptImageModel>> | undefined;
    private nanoGptLoading: Promise<void> | undefined;

    constructor(
        private readonly deps: {
            venice?: VeniceClient;
            nanoGpt?: NanoGptImageClient;
            now?: () => number;
        },
    ) {}

    /** A Venice model read from its list; undefined for one it does not list (or before it could be read). */
    async veniceModel(id: string): Promise<VeniceListedModel | undefined> {
        await this.freshVenice();
        return this.venice?.value.get(id);
    }

    /** What NanoGPT's list says about one model; undefined when it is not listed. */
    async nanoGptModel(id: string): Promise<NanoGptImageModel | undefined> {
        await this.freshNanoGpt();
        return this.nanoGpt?.value.get(id);
    }

    /** One provider's models as Settings offers them. */
    async offers(provider: ImageProviderId): Promise<ImageModelOffer[]> {
        switch (provider) {
            case 'venice': {
                await this.freshVenice();
                const fixed = new Set(VENICE_FIXED_OFFERS.map((offer) => offer.id));
                const listed = [...(this.venice?.value.values() ?? [])].map((m) => m.offer).filter((offer) => !fixed.has(offer.id));
                return [...VENICE_FIXED_OFFERS, ...listed.sort((a, b) => a.label.localeCompare(b.label))];
            }
            case 'nanogpt': {
                await this.freshNanoGpt();
                const listed = [...(this.nanoGpt?.value.values() ?? [])];
                return listed.length > 0 ? listed.map(nanoGptOffer) : NANOGPT_FIXED_OFFERS;
            }
            case 'alibaba':
                return ALIBABA_OFFERS;
            case 'modelscope':
                return MODELSCOPE_OFFERS;
        }
    }

    /** Every provider with its models and whether it can be chosen here. */
    async providers(available: (provider: ImageProviderId) => boolean): Promise<ImageProviderOffer[]> {
        return Promise.all(
            IMAGE_PROVIDERS.map(async (id) => {
                const models = await this.offers(id);
                const fetched = id === 'venice' ? this.venice : id === 'nanogpt' ? this.nanoGpt : undefined;
                return {
                    id,
                    label: IMAGE_PROVIDER_LABELS[id],
                    available: available(id),
                    anyModelId: id === 'modelscope',
                    models,
                    status: {
                        listFetchedAt: fetched && !fetched.failed ? new Date(fetched.at).toISOString() : null,
                        listFailed: fetched?.failed ?? false,
                    },
                };
            }),
        );
    }

    private now(): number {
        return (this.deps.now ?? Date.now)();
    }

    private stale(fetched: Fetched<unknown> | undefined): boolean {
        if (!fetched) return true;
        return this.now() - fetched.at >= (fetched.failed ? FAILED_RETRY_MS : CATALOGUE_TTL_MS);
    }

    private async freshVenice(): Promise<void> {
        const venice = this.deps.venice;
        if (!venice || !this.stale(this.venice)) return;
        this.veniceLoading ??= (async () => {
            try {
                const [inpaint, image] = [await venice.listImageModels('inpaint'), await venice.listImageModels('image')];
                this.venice = { at: this.now(), failed: false, value: veniceListed(inpaint, image) };
            } catch (error) {
                this.logger.warn(`Could not read Venice's image models (${(error as Error).message}); offering the fixed list.`);
                this.venice = { at: this.now(), failed: true, value: this.venice?.value ?? new Map() };
            } finally {
                this.veniceLoading = undefined;
            }
        })();
        await this.veniceLoading;
    }

    private async freshNanoGpt(): Promise<void> {
        const nanoGpt = this.deps.nanoGpt;
        if (!nanoGpt || !this.stale(this.nanoGpt)) return;
        this.nanoGptLoading ??= (async () => {
            try {
                const models = await nanoGpt.listModels();
                this.nanoGpt = { at: this.now(), failed: false, value: new Map(models.map((m) => [m.id, m])) };
            } catch (error) {
                this.logger.warn(`Could not read NanoGPT's image models (${(error as Error).message}); offering the fixed list.`);
                this.nanoGpt = { at: this.now(), failed: true, value: this.nanoGpt?.value ?? new Map() };
            } finally {
                this.nanoGptLoading = undefined;
            }
        })();
        await this.nanoGptLoading;
    }
}

function nanoGptOffer(model: NanoGptImageModel): ImageModelOffer {
    const fixed = NANOGPT_FIXED_OFFERS.find((offer) => offer.id === model.id);
    return {
        id: model.id,
        label: fixed?.label ?? model.name,
        takesReference: model.imageToImage,
        maxReferences: Math.min(model.maxInputImages, MAX_REFERENCE_IMAGES),
        priceNote: 'Free on the NanoGPT subscription',
        free: true,
        onlyOn: null,
    };
}

/** `{ usd }` or a bare number, as Venice writes prices. */
function usd(value: unknown): number | undefined {
    const n = typeof value === 'number' ? value : (value as { usd?: unknown } | undefined)?.usd;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** A model's 1K and 2K price from `pricing.resolutions`, else its flat `inpaint` or `generation` price. */
function pricesOf(pricing: Record<string, any> | undefined, flat: 'inpaint' | 'generation'): ImageModelSpec['prices'] | undefined {
    const oneK = usd(pricing?.resolutions?.['1K']) ?? usd(pricing?.[flat]);
    if (oneK === undefined) return undefined;
    const twoK = usd(pricing?.resolutions?.['2K']);
    return twoK === undefined ? { '1K': oneK } : { '1K': oneK, '2K': twoK };
}

function offersTwoThree(entry: Record<string, any>): boolean {
    const ratios = entry.model_spec?.constraints?.aspectRatios;
    return !Array.isArray(ratios) || ratios.length === 0 || ratios.includes(ASPECT_RATIO);
}

/**
 * Venice's edit models (`?type=inpaint`) that have a text-to-image sibling (the id without `-edit`
 * under `?type=image`), are online and draw 2:3, each with what it costs.
 */
export function veniceListed(inpaint: Record<string, any>[], image: Record<string, any>[]): Map<string, VeniceListedModel> {
    const siblings = new Map(image.filter((e) => typeof e.id === 'string').map((e) => [e.id as string, e]));
    const listed = new Map<string, VeniceListedModel>();
    for (const entry of inpaint) {
        const id = entry.id;
        if (typeof id !== 'string' || !id.endsWith('-edit')) continue;
        const sibling = siblings.get(id.slice(0, -'-edit'.length));
        if (!sibling || entry.model_spec?.offline === true || sibling.model_spec?.offline === true) continue;
        if (!offersTwoThree(entry) || !offersTwoThree(sibling)) continue;
        const editPrices = pricesOf(entry.model_spec?.pricing, 'inpaint');
        const textPrices = pricesOf(sibling.model_spec?.pricing, 'generation');
        if (!editPrices || !textPrices) continue;

        const inputImages = entry.model_spec?.pricing?.inputImages;
        const included = inputImages?.included;
        const maxInputs = entry.model_spec?.constraints?.maxInputImages;
        const editLimit = entry.model_spec?.constraints?.promptCharacterLimit;
        const textLimit = sibling.model_spec?.constraints?.promptCharacterLimit;
        const name = typeof entry.model_spec?.name === 'string' && entry.model_spec.name !== '' ? entry.model_spec.name : id;
        listed.set(id, {
            offer: {
                id,
                label: name,
                takesReference: true,
                maxReferences: Math.min(typeof maxInputs === 'number' && maxInputs > 0 ? maxInputs : MAX_REFERENCE_IMAGES, MAX_REFERENCE_IMAGES),
                priceNote: venicePriceNote(editPrices['1K']),
                free: false,
                onlyOn: null,
            },
            edit: {
                id,
                endpoint: 'multi-edit',
                prices: editPrices,
                ...(usd(inputImages?.additional) !== undefined ? { extraInputImageUsd: usd(inputImages.additional) } : {}),
                ...(typeof included === 'number' && included >= 0 ? { includedInputImages: included } : {}),
                fallbackPromptCharacterLimit: typeof editLimit === 'number' ? editLimit : 1_500,
            },
            text: {
                id: sibling.id,
                endpoint: 'generate',
                prices: textPrices,
                fallbackPromptCharacterLimit: typeof textLimit === 'number' ? textLimit : 1_500,
            },
        });
    }
    return listed;
}

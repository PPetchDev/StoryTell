import {
    ALIBABA_SNAPSHOT_MODEL,
    ImageCallKind,
    SNAPSHOT_MODEL_PRICES,
    SNAPSHOT_MODELS,
    SnapshotModel,
    SnapshotSize,
} from './model-gateway.js';

/**
 * Per-task image provider and model (.scratch/task-model-routes/spec.md, Part 1). Each slot is a
 * provider and a model; a slot left empty (null) is "Same as Snapshot".
 */
export const IMAGE_SLOTS = ['snapshot', 'expression', 'place', 'outfit_sprite', 'wardrobe'] as const;
export type ImageSlot = (typeof IMAGE_SLOTS)[number];

export const IMAGE_PROVIDERS = ['venice', 'nanogpt', 'alibaba', 'modelscope'] as const;
export type ImageProviderId = (typeof IMAGE_PROVIDERS)[number];

export interface ImageRoute {
    provider: ImageProviderId;
    model: string;
}

/** Every slot, each a route or null for "Same as Snapshot". The Snapshot slot is never null. */
export type ImageRoutes = { snapshot: ImageRoute } & Record<Exclude<ImageSlot, 'snapshot'>, ImageRoute | null>;

/** The slots whose every call carries a picture to edit from, so only a model that takes one may be chosen there. */
export const SLOTS_NEEDING_REFERENCE: readonly ImageSlot[] = ['expression', 'outfit_sprite', 'wardrobe'];

/**
 * The slots the dressed stage draws by on its own, unasked (.scratch/living-stage/spec.md, "Money"):
 * routed to a host that costs nothing, they are never drawn on a paid one instead.
 */
export const SLOTS_NEVER_PAID_INSTEAD: readonly ImageSlot[] = ['place', 'outfit_sprite'];

/** The slot each call kind is drawn by. The Reference image and the cut-out are not slots: they stay fixed. */
const SLOT_OF_KIND: Partial<Record<ImageCallKind, ImageSlot>> = {
    snapshot_image: 'snapshot',
    expression_image: 'expression',
    place_picture: 'place',
    outfit_sprite: 'outfit_sprite',
    wardrobe_reference: 'wardrobe',
};

export function slotOfKind(kind: ImageCallKind): ImageSlot | undefined {
    return SLOT_OF_KIND[kind];
}

/** One model a provider offers, as Settings lists it. */
export interface ImageModelOffer {
    /** The value sent back as `model`. */
    id: string;
    label: string;
    /** Whether it edits from pictures; a model that does not draws from text alone. */
    takesReference: boolean;
    /** How many pictures it takes at most: 0 for a text-only model. */
    maxReferences: number;
    /** What one picture costs, in words, for display only. */
    priceNote: string;
    /** Whether a picture costs no money in Usage ($0): a subscription, a plan's Credits or a free daily quota. */
    free: boolean;
    /** The only slots it may be chosen for; null for any slot its pictures allow. */
    onlyOn: ImageSlot[] | null;
}

export interface ImageProviderStatus {
    /** When its model list was last read from the provider (ISO 8601); null for a fixed list or before the first read. */
    listFetchedAt: string | null;
    /** Whether the last read failed, so the list shown is the fixed one. */
    listFailed: boolean;
}

/** One image provider, as Settings lists it. */
export interface ImageProviderOffer {
    id: ImageProviderId;
    label: string;
    /** Whether its key is set on this server, so it can be chosen. */
    available: boolean;
    /** Whether any model id may be typed in besides the listed ones (ModelScope: a LoRA id goes straight in `model`). */
    anyModelId: boolean;
    models: ImageModelOffer[];
    status: ImageProviderStatus;
}

export const IMAGE_PROVIDER_LABELS: Record<ImageProviderId, string> = {
    venice: 'Venice',
    nanogpt: 'NanoGPT subscription',
    alibaba: 'Alibaba plan',
    modelscope: 'ModelScope (free daily quota)',
};

/** The names Settings shows for the Snapshot models of before (`imageModel`). */
export const IMAGE_MODEL_NAMES: Record<SnapshotModel, string> = {
    'seedream-v4-edit': 'Seedream V4.5 edit',
    'seedream-v5-pro-edit': 'Seedream V5 Pro edit',
    'qwen-edit-uncensored': 'Qwen edit uncensored',
    'qwen-image-3.0-pro': 'Qwen Image 3 Pro',
};

export function venicePriceNote(usd: number): string {
    return `$${usd.toFixed(2)} a picture`;
}

/** Venice's fixed models: the Snapshot models of before, offered even when its list cannot be read. */
export const VENICE_FIXED_OFFERS: ImageModelOffer[] = SNAPSHOT_MODELS.filter((id) => id !== ALIBABA_SNAPSHOT_MODEL).map((id) => ({
    id,
    label: IMAGE_MODEL_NAMES[id],
    takesReference: true,
    maxReferences: 3,
    priceNote: venicePriceNote(SNAPSHOT_MODEL_PRICES[id]['1K']),
    free: false,
    onlyOn: null,
}));

const NANOGPT_PRICE_NOTE = 'Free on the NanoGPT subscription';

/**
 * NanoGPT's subscription image models, as `GET /api/subscription/v1/image-models` listed them on
 * 2026-12-08: only qwen-image edits (up to 3 pictures); the others draw from text alone.
 */
export const NANOGPT_FIXED_OFFERS: ImageModelOffer[] = [
    { id: 'qwen-image', label: 'Qwen Image', takesReference: true, maxReferences: 3, priceNote: NANOGPT_PRICE_NOTE, free: true, onlyOn: null },
    { id: 'z-image-turbo', label: 'Z Image Turbo', takesReference: false, maxReferences: 0, priceNote: NANOGPT_PRICE_NOTE, free: true, onlyOn: null },
    { id: 'hidream', label: 'HiDream', takesReference: false, maxReferences: 0, priceNote: NANOGPT_PRICE_NOTE, free: true, onlyOn: null },
    { id: 'chroma', label: 'Chroma', takesReference: false, maxReferences: 0, priceNote: NANOGPT_PRICE_NOTE, free: true, onlyOn: null },
];

export const ALIBABA_OFFERS: ImageModelOffer[] = [
    { id: ALIBABA_SNAPSHOT_MODEL, label: IMAGE_MODEL_NAMES[ALIBABA_SNAPSHOT_MODEL], takesReference: true, maxReferences: 3, priceNote: "Paid by the Alibaba plan's Credits", free: true, onlyOn: null },
    // Wan 2.7 takes 0-9 input pictures on the same endpoint and body; the app sends 3 at most.
    // Both drew in about 8-12 s by hand (2026-12-08), against 60-210 s for Qwen Image 3 Pro.
    { id: 'wan2.7-image', label: 'Wan 2.7 Image', takesReference: true, maxReferences: 3, priceNote: "Paid by the Alibaba plan's Credits", free: true, onlyOn: null },
    { id: 'wan2.7-image-pro', label: 'Wan 2.7 Image Pro', takesReference: true, maxReferences: 3, priceNote: "Paid by the Alibaba plan's Credits", free: true, onlyOn: null },
];

const MODELSCOPE_PRICE_NOTE = 'Free daily ModelScope quota';

/**
 * ModelScope's suggestions. Any other model id may be typed in (a LoRA id goes straight in
 * `model`); one not listed here is taken as drawing from text alone.
 */
export const MODELSCOPE_OFFERS: ImageModelOffer[] = [
    { id: 'Qwen/Qwen-Image-2.1', label: 'Qwen Image 2.1 (edit, one picture)', takesReference: true, maxReferences: 1, priceNote: MODELSCOPE_PRICE_NOTE, free: true, onlyOn: null },
    { id: 'Qwen/Qwen-Image-Edit-2511', label: 'Qwen Image Edit 2511 (one picture)', takesReference: true, maxReferences: 1, priceNote: MODELSCOPE_PRICE_NOTE, free: true, onlyOn: null },
    { id: 'Trapdaar/ClearAnime_MossSft', label: 'ClearAnime MossSft (text only)', takesReference: false, maxReferences: 0, priceNote: MODELSCOPE_PRICE_NOTE, free: true, onlyOn: null },
    // It ignores outfit words, so it never draws a Character's look: Snapshots only.
    { id: 'Trapdaar/ClearAnime_ZiT2', label: 'ClearAnime ZiT2 (text only, Snapshots only)', takesReference: false, maxReferences: 0, priceNote: MODELSCOPE_PRICE_NOTE, free: true, onlyOn: ['snapshot'] },
];

/** A ModelScope model id as typed: `owner/name`. */
export const MODELSCOPE_MODEL_ID = /^[A-Za-z0-9][\w.-]{0,99}\/[\w.-]{1,150}$/;

/** What a ModelScope model typed in, and not among the suggestions, is taken to be. */
export function modelScopeOffer(id: string): ImageModelOffer {
    return MODELSCOPE_OFFERS.find((offer) => offer.id === id) ?? { id, label: id, takesReference: false, maxReferences: 0, priceNote: MODELSCOPE_PRICE_NOTE, free: true, onlyOn: null };
}

/** Where the Snapshot model of before (`imageModel`) draws. */
export function snapshotRouteOf(imageModel: SnapshotModel): ImageRoute {
    return imageModel === ALIBABA_SNAPSHOT_MODEL ? { provider: 'alibaba', model: imageModel } : { provider: 'venice', model: imageModel };
}

/** Wardrobe pictures were drawn on the Alibaba plan before routes, so that is where an unset Wardrobe slot draws. */
export const WARDROBE_ROUTE_BEFORE: ImageRoute = { provider: 'alibaba', model: ALIBABA_SNAPSHOT_MODEL };

/**
 * Every slot's route from what is stored. A slot never stored draws where it did before routes:
 * Snapshot by `imageModel`, Wardrobe on Alibaba, the rest "Same as Snapshot". A slot stored as
 * null is "Same as Snapshot".
 */
export function routesOf(stored: Partial<ImageRoutes> | undefined, imageModel: SnapshotModel): ImageRoutes {
    const routes = {} as Record<ImageSlot, ImageRoute | null>;
    for (const slot of IMAGE_SLOTS) {
        const saved = stored?.[slot];
        if (saved !== undefined) routes[slot] = saved;
        else routes[slot] = slot === 'wardrobe' ? WARDROBE_ROUTE_BEFORE : null;
    }
    return { ...routes, snapshot: routes.snapshot ?? snapshotRouteOf(imageModel) };
}

/**
 * The route a slot draws by. An empty slot is the Snapshot's route, except that the Alibaba plan
 * draws only what names it (.scratch/alibaba-snapshots/spec.md): with Alibaba on Snapshot, an empty
 * Expression, Place or outfit slot draws with Alibaba's Venice stand-in, as before routes.
 */
export function effectiveRoute(routes: ImageRoutes, slot: ImageSlot, imageModel: SnapshotModel): ImageRoute {
    const own = routes[slot];
    if (own) return own;
    const snapshot = routes.snapshot;
    if (snapshot.provider === 'alibaba' && slot !== 'wardrobe') return { provider: 'venice', model: imageModel };
    return snapshot;
}

/** The Settings an image draw reads. */
export interface ImagePlanSettings {
    imageModel: SnapshotModel;
    snapshotSize: SnapshotSize;
    /** As stored; a slot never stored draws where it did before routes (routesOf). */
    imageRoutes?: Partial<ImageRoutes>;
}

/** Where a picture would be drawn now, and its list price there. */
export interface ImageQuote {
    provider: ImageProviderId;
    model: string;
    priceUsd: number;
}

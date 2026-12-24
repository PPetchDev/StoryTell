import { AlibabaNotSetUpError, ImageProviderNotSetUpError, ImageRouteRefusedError } from '../../../errors/image.errors.js';
import {
    effectiveRoute,
    IMAGE_PROVIDER_LABELS,
    ImagePlanSettings,
    ImageQuote,
    ImageProviderId,
    ImageRoute,
    modelScopeOffer,
    NANOGPT_FIXED_OFFERS,
    routesOf,
    slotOfKind,
    SLOTS_NEVER_PAID_INSTEAD,
} from '../image-routes.js';
import { ImageCallKind, SNAPSHOT_MODELS, SnapshotModel, SnapshotSize } from '../model-gateway.js';
import { ImageCatalogue } from './image-catalogue.js';
import { drawnSize, IMAGE_MODELS, imageListPrice, ImageModelSpec, imageModelForKind } from './model-table.js';
import { NanoGptImageModel } from './nanogpt-image-client.js';

export type { ImagePlanSettings };

export interface VenicePlan {
    provider: 'venice';
    spec: ImageModelSpec;
    size: SnapshotSize;
    priceUsd: number;
}

/** Where one picture will be drawn, and its list price there. */
export type ImagePlan =
    | VenicePlan
    | { provider: 'alibaba'; model: string; size: SnapshotSize; priceUsd: 0 }
    | { provider: 'modelscope'; model: string; priceUsd: 0 }
    | { provider: 'nanogpt'; model: string; listed: NanoGptImageModel | undefined; priceUsd: 0 };

export interface ImagePlanContext {
    /** Whether a provider's key is set here. */
    available(provider: ImageProviderId): boolean;
    catalogue: ImageCatalogue;
}

/** Venice's size and price for a model, as before routes: Reference images ask for 2K, Snapshots for the Settings size, the rest 1K. */
function onVenice(kind: ImageCallKind, spec: ImageModelSpec, referenceCount: number, snapshotSize: SnapshotSize): VenicePlan {
    const wanted = kind === 'reference_image' ? '2K' : kind === 'snapshot_image' ? snapshotSize : '1K';
    const size = drawnSize(spec, wanted);
    return { provider: 'venice', spec, size, priceUsd: imageListPrice(spec, size, referenceCount) };
}

/** The Venice default of a call: the Settings Snapshot model (or its stand-in), and its text sibling when there is no picture. */
export function veniceDefaultPlan(kind: ImageCallKind, referenceCount: number, settings: ImagePlanSettings): VenicePlan {
    return onVenice(kind, IMAGE_MODELS[imageModelForKind(kind, settings.imageModel, referenceCount)], referenceCount, settings.snapshotSize);
}

function notSetUp(provider: ImageProviderId): Error {
    return provider === 'alibaba' ? new AlibabaNotSetUpError() : new ImageProviderNotSetUpError(IMAGE_PROVIDER_LABELS[provider]);
}

/**
 * Where a picture of `kind` with `referenceCount` pictures to edit from is drawn now
 * (.scratch/task-model-routes/spec.md): its slot's route, or the Venice default where that route
 * cannot draw it (no key here, a text-only model given pictures, a Venice model no longer listed).
 * Wardrobe has no Venice default, and neither has a Place picture or an outfit routed to a host that
 * costs nothing (.scratch/living-stage/spec.md, "Money"): there it is an error in words.
 */
export async function planImage(kind: ImageCallKind, referenceCount: number, settings: ImagePlanSettings, ctx: ImagePlanContext): Promise<ImagePlan> {
    const slot = slotOfKind(kind);
    if (!slot) return veniceDefaultPlan(kind, referenceCount, settings);
    const route: ImageRoute = effectiveRoute(routesOf(settings.imageRoutes, settings.imageModel), slot, settings.imageModel);
    const cannot = (why: () => Error): ImagePlan => {
        if (slot === 'wardrobe' || (route.provider !== 'venice' && SLOTS_NEVER_PAID_INSTEAD.includes(slot))) throw why();
        return veniceDefaultPlan(kind, referenceCount, settings);
    };
    const tooMany = (name: string, max: number) => () =>
        new ImageRouteRefusedError(max === 0 ? `${name} draws from text alone, so it cannot edit this picture.` : `${name} takes at most ${max} picture${max === 1 ? '' : 's'}.`);

    if (route.provider !== 'venice' && !ctx.available(route.provider)) return cannot(() => notSetUp(route.provider));
    switch (route.provider) {
        case 'venice': {
            if ((SNAPSHOT_MODELS as readonly string[]).includes(route.model)) {
                const model = imageModelForKind(kind, route.model as SnapshotModel, referenceCount);
                return onVenice(kind, IMAGE_MODELS[model], referenceCount, settings.snapshotSize);
            }
            const listed = await ctx.catalogue.veniceModel(route.model);
            if (!listed) return cannot(() => new ImageRouteRefusedError(`${route.model} is not offered by Venice now.`));
            if (referenceCount > listed.offer.maxReferences) return cannot(tooMany(listed.offer.label, listed.offer.maxReferences));
            return onVenice(kind, referenceCount === 0 ? listed.text : listed.edit, referenceCount, settings.snapshotSize);
        }
        case 'alibaba':
            return { provider: 'alibaba', model: route.model, size: slot === 'snapshot' ? settings.snapshotSize : '1K', priceUsd: 0 };
        case 'modelscope': {
            const offer = modelScopeOffer(route.model);
            if (referenceCount > offer.maxReferences) return cannot(tooMany(offer.label, offer.maxReferences));
            return { provider: 'modelscope', model: route.model, priceUsd: 0 };
        }
        case 'nanogpt': {
            const listed = await ctx.catalogue.nanoGptModel(route.model);
            const fixed = NANOGPT_FIXED_OFFERS.find((offer) => offer.id === route.model);
            const max = listed ? (listed.imageToImage ? listed.maxInputImages : 0) : (fixed?.maxReferences ?? 0);
            if (referenceCount > max) return cannot(tooMany(listed?.name ?? fixed?.label ?? route.model, max));
            return { provider: 'nanogpt', model: route.model, listed, priceUsd: 0 };
        }
    }
}

/** A plan as the caller sees it: the provider, the model and the list price. */
export function quoteOf(plan: ImagePlan): ImageQuote {
    return { provider: plan.provider, model: plan.provider === 'venice' ? plan.spec.id : plan.model, priceUsd: plan.priceUsd };
}

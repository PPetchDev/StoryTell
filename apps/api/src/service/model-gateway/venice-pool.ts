import { AlibabaNotSetUpError, ImageProviderNotSetUpError, ImageRouteRefusedError } from '../../errors/image.errors.js';
import type { ImagePlanSettings } from './image-routes.js';
import type { ImageCallKind } from './model-gateway.js';
import { ModelGateway } from './model-gateway.js';

/** True when the Venice pool's remaining credit is known and used up: new audio is refused before any call. */
export async function venicePoolUsedUp(gateway: ModelGateway): Promise<boolean> {
    const remaining = (await gateway.remainingCredit()).image.remainingUsd;
    return remaining !== null && remaining <= 0;
}

/**
 * Whether a picture of `kind` would be drawn on Venice, and so spend its pool, with these Settings
 * (.scratch/living-stage/spec.md, "Money"). A slot whose own host cannot draw it is not: that is an
 * error at the draw, never a paid picture. Makes no paid call.
 */
export async function drawsOnVenice(gateway: ModelGateway, kind: ImageCallKind, referenceCount: number, settings: ImagePlanSettings): Promise<boolean> {
    try {
        return (await gateway.quoteImage(kind, referenceCount, settings)).provider === 'venice';
    } catch (error) {
        if (error instanceof ImageRouteRefusedError || error instanceof ImageProviderNotSetUpError || error instanceof AlibabaNotSetUpError) return false;
        throw error;
    }
}

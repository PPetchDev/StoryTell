import { AppError } from './app-error.js';

export class ImageNotFoundError extends AppError {
    constructor() {
        super('404.002.001', 'Image not found.');
    }
}

/** A path that is absolute or climbs out of the image folder. */
export class InvalidImagePathError extends AppError {
    constructor() {
        super('400.002.002', 'Invalid image path.');
    }
}

/** A candidate that is gone: picked, replaced by a newer round, expired, or never made. */
export class ReferenceCandidateNotFoundError extends AppError {
    constructor() {
        super('404.002.003', 'Those candidates are gone. Generate again to pick one.');
    }
}

/** A Reference image is drawn from Appearance, so there is nothing to draw without one. */
export class NoAppearanceError extends AppError {
    constructor() {
        super('422.002.004', "Write the Character's Appearance first; the Reference image is drawn from it.");
    }
}

export class SnapshotNotFoundError extends AppError {
    constructor() {
        super('404.002.005', 'No such Snapshot in this Story.');
    }
}

/** A Snapshot job is transient: it is gone once its Snapshot is stored, dismissed, or the API restarted. */
export class SnapshotJobNotFoundError extends AppError {
    constructor() {
        super('404.002.006', 'That Snapshot is no longer being made. Take it again.');
    }
}

/** Retry applies only to a job that failed. */
export class SnapshotJobNotFailedError extends AppError {
    constructor() {
        super('409.002.007', 'That Snapshot is still being made.');
    }
}

/** An upload with no file in its `image` field. */
export class NoImageFileError extends AppError {
    constructor() {
        super('400.002.008', 'Send the picture as the `image` field of a multipart form.');
    }
}

/** An upload whose bytes are not a PNG, JPEG or WebP picture, whatever its name says. */
export class UnsupportedImageError extends AppError {
    constructor() {
        super('415.002.009', 'That file is not a PNG, JPEG or WebP picture.');
    }
}

export class ImageTooLargeError extends AppError {
    constructor(maxMegabytes: number) {
        super('413.002.010', `That picture is too large: at most ${maxMegabytes} MB.`);
    }
}

/** A Snapshot size the Snapshot model is not drawn at (Settings offers 2K only where Venice has it). */
export class SnapshotSizeNotOfferedError extends AppError {
    constructor(model: string, size: string) {
        super('422.002.011', `${model} is not offered at ${size}.`);
    }
}

/** A written Snapshot prompt is held only until drawn, replaced by a newer one, an hour old, or the API restarted. */
export class SnapshotPromptNotFoundError extends AppError {
    constructor() {
        super('404.002.012', 'That Snapshot prompt is gone. Write it again.');
    }
}

/** A thumbnail width the store doesn't make (audit H33): the web asks for one of THUMBNAIL_WIDTHS. */
export class InvalidThumbnailWidthError extends AppError {
    constructor(widths: readonly number[]) {
        super('400.002.013', `A thumbnail is ${widths.join(' or ')} pixels wide.`);
    }
}

/** `still` or `v` on an image address with a value, a mix or a missing `w` the store has no picture for. */
export class InvalidThumbnailKindError extends AppError {
    constructor() {
        super('400.002.022', 'Ask for a thumbnail with `w`, and with `still=1` or `v=2`, not both.');
    }
}

/** A face square set on the Role's or a Persona's picture when there is no picture (.scratch/your-faces/spec.md). */
export class NoPictureToCropError extends AppError {
    constructor() {
        super('409.003.040', 'Add a picture first: there is no face to pick without one.');
    }
}

/** An uploaded cut-out that is not a PNG or WebP with see-through pixels: a JPEG, or a fully opaque picture such as a painted checkerboard. */
export class NotSeeThroughError extends AppError {
    constructor() {
        super('415.002.014', 'A cut-out must be a PNG or WebP with a see-through background.');
    }
}

/** An uploaded cut-out of another shape (width to height) than the picture it belongs to: the picture's face square would miss the face on it. */
export class CutoutShapeMismatchError extends AppError {
    constructor() {
        super('422.002.023', "A cut-out must have the same shape as its picture. Keep the empty space around the figure: don't trim or crop it.");
    }
}

/** The app's own background remover was asked for by name where it is not set up (its model file is missing). */
export class OwnCutoutUnavailableError extends AppError {
    constructor() {
        super('409.002.015', "The app's own background remover is not set up on this computer.");
    }
}

/** Frames uploaded without any patch (.scratch/living-stage/spec.md): either eyes or mouth may be missing, never both. */
export class MissingFramesImagesError extends AppError {
    constructor() {
        super('400.002.020', 'Send at least one of the `eyes` or `mouth` pictures in the multipart form.');
    }
}

/** A frames box that is not `{ x, y, w, h }` in fractions of the cut-out, inside it (.scratch/living-stage/spec.md). */
export class InvalidFramesBoxError extends AppError {
    constructor() {
        super('422.002.021', 'The frames box must be { x, y, w, h } in fractions of the cut-out, inside it.');
    }
}

/** The soft cut-out was asked for a picture whose background is not one flat, tinted colour (.scratch/soft-cutout/spec.md). */
export class SoftCutoutUnsuitableError extends AppError {
    constructor() {
        super('409.002.016', 'A soft cut-out needs a picture drawn on one flat colour that is not white, grey or black.');
    }
}

/** Qwen Image 3 Pro (the Alibaba model) was chosen as the Snapshot model where no Alibaba key is set (.scratch/alibaba-snapshots/spec.md). */
export class AlibabaNotSetUpError extends AppError {
    constructor() {
        super('409.002.017', 'Qwen Image 3 Pro needs an Alibaba key, and none is set on this server.');
    }
}

/** An image provider was chosen for a slot where its key is not set on this server (.scratch/task-model-routes/spec.md). */
export class ImageProviderNotSetUpError extends AppError {
    constructor(providerName: string) {
        super('409.002.018', `${providerName} needs its key, and none is set on this server.`);
    }
}

/** An image route Settings cannot take: a model not offered for that slot, or none for Snapshot. Nothing is saved. */
export class ImageRouteRefusedError extends AppError {
    constructor(message: string) {
        super('422.002.019', message);
    }
}

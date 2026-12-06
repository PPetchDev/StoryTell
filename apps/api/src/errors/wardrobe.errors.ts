import { AppError } from './app-error.js';

/** No Wardrobe with that id on that Character (.scratch/outfit-references/spec.md). */
export class WardrobeNotFoundError extends AppError {
    constructor() {
        super('404.003.170', 'Wardrobe not found on this Character.');
    }
}

/** A Wardrobe that can't be saved as sent: the message says why. */
export class InvalidWardrobeError extends AppError {
    constructor(reason: string) {
        super('422.003.171', `That Wardrobe can't be saved: ${reason}`);
    }
}

/** A Character already has the most Wardrobes it can hold. */
export class WardrobeLimitError extends AppError {
    constructor(max: number) {
        super('422.003.172', `A Character can have at most ${max} Wardrobes.`);
    }
}

/** A Wardrobe's picture is drawn from the Character's Reference image, so there must be one. */
export class NoReferenceImageForWardrobeError extends AppError {
    constructor() {
        super('409.003.173', "Add a Reference image first: a Wardrobe's picture is drawn from it.");
    }
}

/** A Wardrobe with no words has no clothing to draw. */
export class NoWardrobeWordsError extends AppError {
    constructor() {
        super('422.003.174', "Write the Wardrobe's clothing first: its picture is drawn from those words.");
    }
}

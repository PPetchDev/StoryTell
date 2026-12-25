import type { ChatStage, StageSprite } from './chat';

/** What the dressed stage shows for one line (.scratch/dressed-stage/spec.md, "Each line at its moment"). */
export interface StageMoment {
    /** The place picture behind it; null for none drawn. */
    placePicturePath: string | null;
    /** A Character's drawn outfit then; undefined shows their Expressions (their usual clothes, or nothing drawn yet). */
    sprites(characterId: number | null): StageSprite[] | undefined;
}

/**
 * The stage as it was at a Message: the latest place and outfit changes made at or before it, in
 * the Chat's order. A line with no Message yet (being sent or written) is at the newest moment. An
 * older stage answer without the history shows the stage as it is now.
 */
export function stageAt(stage: ChatStage | null | undefined, messageIds: readonly number[], messageId: number | null): StageMoment {
    if (!stage) return { placePicturePath: null, sprites: () => undefined };
    if (!stage.places || !stage.outfitChanges) {
        return { placePicturePath: stage.placePicturePath, sprites: (id) => stage.outfits.find((outfit) => outfit.characterId === id)?.sprites };
    }
    const order = new Map(messageIds.map((id, index) => [id, index]));
    const at = messageId === null ? Number.POSITIVE_INFINITY : (order.get(messageId) ?? Number.POSITIVE_INFINITY);
    const when = (id: number | null) => (id === null ? -1 : (order.get(id) ?? -1));
    let placePicturePath: string | null = null;
    for (const place of stage.places) if (when(place.messageId) <= at) placePicturePath = place.imagePath;
    const dressed = new Map<number, StageSprite[] | undefined>();
    for (const change of stage.outfitChanges) {
        if (when(change.messageId) > at) continue;
        dressed.set(change.characterId, change.usual || change.sprites.length === 0 ? undefined : change.sprites);
    }
    return { placePicturePath, sprites: (id) => (id === null ? undefined : dressed.get(id)) };
}

/** What the thread's banners need of one moment, as plain values a row can compare. */
export interface BannerStage {
    placePicturePath: string | null;
    /** The drawn outfits worn then, by Character id; one in their usual clothes is left out. */
    outfits: Readonly<Record<number, StageSprite[]>>;
}

/** The stage at every Message, and now (a reply being written). */
export interface StageMoments {
    at: ReadonlyMap<number, BannerStage>;
    now: BannerStage;
}

/** Where changes made by no Message of the Chat are kept: before its first one. */
const START = 0;

function changesByMessage<T extends { messageId: number | null }>(changes: readonly T[], known: ReadonlySet<number>): Map<number, T[]> {
    const map = new Map<number, T[]>();
    for (const change of changes) {
        const id = change.messageId !== null && known.has(change.messageId) ? change.messageId : START;
        const list = map.get(id);
        if (list) list.push(change);
        else map.set(id, [change]);
    }
    return map;
}

/** `stageAt` for a whole Chat in one pass over its changes, so a long thread is not walked once per Message. */
export function stageMoments(stage: ChatStage | null | undefined, messageIds: readonly number[]): StageMoments {
    const at = new Map<number, BannerStage>();
    let now: BannerStage = { placePicturePath: null, outfits: {} };
    // Not dressed, or an older answer without the history: the same at every Message.
    if (!stage?.places || !stage.outfitChanges) {
        if (stage) now = { placePicturePath: stage.placePicturePath, outfits: Object.fromEntries(stage.outfits.map((outfit) => [outfit.characterId, outfit.sprites])) };
        for (const id of messageIds) at.set(id, now);
        return { at, now };
    }
    // A change by a Message no longer in the Chat (or by none) was there from the start, as in stageAt.
    const known = new Set(messageIds);
    const placesBy = changesByMessage(stage.places, known);
    const outfitsBy = changesByMessage(stage.outfitChanges, known);
    for (const id of [START, ...messageIds]) {
        const places = placesBy.get(id);
        const changes = outfitsBy.get(id);
        if (places || changes) {
            const outfits: Record<number, StageSprite[]> = { ...now.outfits };
            for (const change of changes ?? []) {
                if (change.usual || change.sprites.length === 0) delete outfits[change.characterId];
                else outfits[change.characterId] = change.sprites;
            }
            now = { placePicturePath: places ? places[places.length - 1].imagePath : now.placePicturePath, outfits };
        }
        if (id !== START) at.set(id, now);
    }
    return { at, now };
}

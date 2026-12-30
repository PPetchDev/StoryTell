/**
 * Painted World Maps (.scratch/world-map/spec.md): a picture of a Story's world with its big Places
 * on it. Each is one data file beside this one, the only copy: the API serves it with the Places of
 * the Story it belongs to. Every number is px of the painting. Nothing here reaches a prompt.
 */

export interface PaintedMapPoint {
    x: number;
    y: number;
}

/** The ground that answers a tap. */
export interface PaintedMapArea {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** An oval, from its middle to its edge. */
export interface PaintedMapVeil extends PaintedMapPoint {
    across: number;
    down: number;
}

/** A cloud over a Place, by its middle. */
export interface PaintedMapCloud extends PaintedMapPoint {
    picture: string;
    width: number;
    /** 0 to 1. */
    strength: number;
}

/** What the map says of one big Place. */
export interface PaintedMapLook {
    touch: PaintedMapArea;
    /** The middle of its name's plate. */
    nameAt: PaintedMapPoint;
    /** Where the story's mark stands when the story is there, or at a Place inside it. */
    pin: PaintedMapPoint;
    ring: PaintedMapPoint;
    /** Both lie over it while the Chat has not been there. */
    veil: PaintedMapVeil;
    mist: PaintedMapCloud[];
    /** Smoke only once the Chat has been there. */
    chimneys: PaintedMapPoint[];
}

export interface PaintedMapSpot extends PaintedMapLook {
    key: string;
    /** As the Story names it when it is given the map; from then on the Place itself counts, not its name. */
    place: string;
}

export interface PaintedMap {
    key: string;
    width: number;
    height: number;
    /** These always smoke. */
    chimneys: PaintedMapPoint[];
    spots: PaintedMapSpot[];
}

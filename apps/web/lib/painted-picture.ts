import { Townsperson } from './painted-day';
import { Face } from './painted-room';
import { Walker } from './painted-walker';

// Which picture shows somebody in a painted Room now (brief 2026-12-29-valcrest-round-2-brief, section 9). Everybody faces
// eight ways, but not everybody was drawn eight ways: a missing one is the opposite side mirrored, or the way nearest to it.

export interface Shown {
    name: string;
    mirrored: boolean;
}

/** The nearest pictures for a way, the best first. Straight up and down without a picture is the side they last looked to. */
const NEAREST: Record<Face, (side: 'e' | 'w') => Array<[face: Face, mirrored: boolean]>> = {
    s: (side) => [['s', false], ...NEAREST[`s${side}`](side)],
    n: (side) => [['n', false], ...NEAREST[`n${side}`](side)],
    e: () => [['e', false], ['se', false]],
    w: () => [['w', false], ['e', true], ['sw', false], ['se', true]],
    se: () => [['se', false]],
    sw: () => [['sw', false], ['se', true]],
    ne: () => [['ne', false]],
    nw: () => [['nw', false], ['ne', true]],
};

/** One walk of a sprite, however many pictures it has: E and W have 6, the others 8. */
const WALK_SECONDS = 0.8;
/** A step, standing, the other step, standing. */
const TOWN_STEPS = [0, 1, 2, 1];

export function pictureOf(who: Walker | Townsperson, has: (name: string) => boolean): Shown {
    const { look, face, side, moving, walked } = who;
    if (has(`${look}_stand_se`)) {
        for (const [way, mirrored] of NEAREST[face](side)) {
            if (!moving && has(`${look}_stand_${way}`)) return { name: `${look}_stand_${way}`, mirrored };
            if (!moving || !has(`${look}_walk_${way}_0`)) continue;
            const steps = has(`${look}_walk_${way}_7`) ? 8 : 6;
            return { name: `${look}_walk_${way}_${Math.floor((walked / WALK_SECONDS) * steps) % steps}`, mirrored };
        }
    }
    if ('person' in who) {
        const step = moving ? Math.floor(walked * 6) % 4 : 1;
        if (face === 's' || face === 'n') return { name: `${look}_${face}${TOWN_STEPS[step]}`, mirrored: false };
        return { name: `${look}_${(face.startsWith('n') ? 4 : 0) + step}`, mirrored: face.endsWith('w') };
    }
    return { name: look, mirrored: false };
}

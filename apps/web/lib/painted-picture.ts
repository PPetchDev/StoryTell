import { Townsperson } from './painted-day';
import { Face } from './painted-room';
import { glanceOf, posePicture } from './painted-seated';
import { tilesOf, Walker } from './painted-walker';

// Which picture shows somebody in a painted Room now (brief 2026-12-29-valcrest-round-2-brief, section 9). Everybody faces
// eight ways, but not everybody was drawn eight ways: a missing one is the opposite side mirrored, or the way nearest to it.

export interface Shown {
    name: string;
    mirrored: boolean;
}

/** The nearest pictures for a way, the best first. Straight up, down or to a side without a picture is the way they last looked to. */
const NEAREST: Record<Face, (side: 'e' | 'w', lean: 's' | 'n') => Array<[face: Face, mirrored: boolean]>> = {
    s: (side, lean) => [['s', false], ...NEAREST[`s${side}`](side, lean)],
    n: (side, lean) => [['n', false], ...NEAREST[`n${side}`](side, lean)],
    e: (side, lean) => [['e', false], ...NEAREST[`${lean}e`](side, lean)],
    w: (side, lean) => [['w', false], ['e', true], ...NEAREST[`${lean}w`](side, lean)],
    se: () => [['se', false]],
    sw: () => [['sw', false], ['se', true]],
    ne: () => [['ne', false]],
    nw: () => [['nw', false], ['ne', true]],
};

/** How many pictures one walk may have, the most first: of whoever has the last of them. */
const WALKS = [16, 8, 6];
/** A step, standing, the other step, standing. */
const TOWN_STEPS = [0, 1, 2, 1];

/** `pose` is what somebody who stays at a place shows there. */
export function pictureOf(who: Walker | Townsperson, has: (name: string) => boolean, pose: string | null = null): Shown {
    const { look, side, lean, walked, shows } = who;
    const moving = who.moving && !who.onSpot;
    const face = (pose === null || shows !== who.face ? null : glanceOf(pose)) ?? shows;
    const posed = pose && face === who.face && face === shows ? posePicture(look, face, pose, who.on !== null, has) : null;
    if (posed) return posed;
    if (has(`${look}_stand_se`)) {
        for (const [way, mirrored] of NEAREST[face](side, lean)) {
            if (!moving && has(`${look}_stand_${way}`)) return { name: `${look}_stand_${way}`, mirrored };
            if (!moving || !has(`${look}_walk_${way}_0`)) continue;
            const steps = WALKS.find((many) => has(`${look}_walk_${way}_${many - 1}`)) ?? 6;
            return { name: `${look}_walk_${way}_${Math.floor((walked / tilesOf(who)) * steps) % steps}`, mirrored };
        }
    }
    if ('person' in who) {
        const step = moving ? Math.floor((walked / tilesOf(who)) * 4) % 4 : 1;
        if (face === 's' || face === 'n') return { name: `${look}_${face}${TOWN_STEPS[step]}`, mirrored: false };
        return { name: `${look}_${((face.length === 1 ? lean : face).startsWith('n') ? 4 : 0) + step}`, mirrored: face.endsWith('w') };
    }
    return { name: look, mirrored: false };
}

/** How far the body comes up as one leg passes the other, in px of the drawing. */
const RISES = 1.6;

/** How far up they are in their step now. Whoever is drawn walking has it in the pictures already; the four old ones have none of it. */
export function riseOf(who: Walker | Townsperson, has: (name: string) => boolean): number {
    if (!('person' in who) || !who.moving || who.onSpot || has(`${who.look}_stand_se`)) return 0;
    const walk = who.walked / tilesOf(who);
    return RISES * who.pace * (0.5 - 0.5 * Math.cos(4 * Math.PI * (walk - 1 / 8)));
}

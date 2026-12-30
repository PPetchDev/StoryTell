// Where a lamp shows in the river of a painted Room: a streak on the water in front of it or behind it, straight up or down
// the screen from under its lantern. Measured once, on the mask of the water, so no lamp needs to be told where the river is.

/** In px of the drawing. `far` ends are where the streak has faded: above the near end for a lamp on the bank in front. */
export interface Streak {
    x: number;
    near: number;
    far: number;
}

/** So far from its foot a lamp still lights the water: down past the wall it stands on, or up past the fence behind it. */
const DOWN = 80;
const UP = 60;
const LONGEST = 140;
/** Less water than this is a gap between two boats. */
const SHORTEST = 24;

/** `foot` is the ground under a lantern; `isWater` answers for a point of the drawing. Null with no water by it. */
export function streakOf(foot: { x: number; y: number }, isWater: (x: number, y: number) => boolean): Streak | null {
    for (const [way, reach] of [[1, DOWN], [-1, UP]] as const) {
        for (let far = 0; far <= reach; far += 2) {
            const near = foot.y + way * far;
            if (!isWater(foot.x, near)) continue;
            let long = 0;
            while (long < LONGEST && isWater(foot.x, near + way * (long + 2))) long += 2;
            if (long >= SHORTEST) return { x: foot.x, near, far: near + way * long };
        }
    }
    return null;
}

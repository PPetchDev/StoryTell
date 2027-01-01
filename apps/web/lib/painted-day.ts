import { ahead, distance, Face, faceOf, fromLine, Ground, opposite, PaintedRound, PaintedRoundStep, PaintedSeconds, PaintedStop, PaintedTownspeople, Spot, TimeOfDay } from './painted-room';
import { Company, isBusy, Seat } from './painted-seated';
import { advance, ON_TOP, ROOM_TO_STAND, STROLL, stroll, turn, turnTo, Walker, walker } from './painted-walker';

// The day of the townspeople (brief 2026-12-29-valcrest-round-2-brief, sections 5 and 8): each walks a round of stops and
// doors, stands at a stop and faces what they came for, and goes in at a door and comes out again. Scenery: nothing of it
// is saved, sent or known to the story.

/** Going in and coming out: how long they fade, and from the step to the door how many tiles, and how many a second. */
const FADE_SECONDS = 0.35;
const DOORWAY: Doorway = { tiles: 0.9, speed: STROLL };
interface Doorway {
    tiles: number;
    speed: number;
    /** Seconds they fade, at the far end; FADE_SECONDS when it does not say. */
    fade?: number;
    /** Steps up to it, measured on the painting: so many tiles on, the feet are so many px of the drawing above the ground. */
    steps?: ReadonlyArray<readonly [tiles: number, lift: number]>;
}
/** The Cathedral has a stair in front, and the streets and lanes go on out of the town: painted, and not for the owner. */
const DOORWAYS: Readonly<Record<string, Doorway>> = {
    cathedral: { tiles: 1.8, speed: 1.1, steps: [[0.45, 0], [0.6, 8], [0.74, 8], [0.88, 18], [1.02, 18], [1.16, 28], [1.3, 28], [1.44, 37]] },
    'north-street': { tiles: 3.6, speed: STROLL, fade: 1.5 },
    'east-road': { tiles: 3.6, speed: STROLL, fade: 1.5 },
    'valcrest-road': { tiles: 3.6, speed: STROLL, fade: 1.5 },
    'hushwood-road': { tiles: 3.6, speed: STROLL, fade: 1.5 },
    'green-lane': { tiles: 3.6, speed: STROLL, fade: 1.5 },
};
/** Nobody hurries at a door who is slower everywhere else. */
const speedAt = (who: Walker, door: PaintedStop) => Math.min(who.speed, (DOORWAYS[door.key] ?? DOORWAY).speed);
/** Who is this near a door's step is waiting for it. */
const AT_DOOR = 3;
/** An owner who stays on a door's step this many seconds has it: whoever waits goes on with their round. */
const DOOR_TAKEN = 8;
/** Who waits stands at least this far from the step, so whoever comes out has room. */
const CLEAR_OF_STEP = 1.3;
/** Two who stand are clear of each other's clothes on the screen: this many tiles apart from left to right, or so far up and down that one stands at the other's head. */
const BESIDE = 1.5;
const BEHIND = 6;
/** So long somebody who stands before or behind the owner waits before they make room: time to be spoken to. */
export const MAKE_ROOM = 1;
/** What a stop is for lies about this far in front of it. */
const THING_AHEAD = 1.8;
/** How long somebody stopped by the owner waits before the next try. */
const TRY_AGAIN = 1.2;
/** How many are on their way when the Room opens. */
const ON_THE_WAY = 0.4;
const LOOKS_BACK = 1.5;
/** How far round somebody who stands they walk: wide where there is room, so the two seldom cover each other; the East road leaves half a tile beside somebody in its middle. */
const ROUND = [1.6, 0.95, 0.75, 0.49];
/** Nearer than this to somebody ahead is through them; the owner has more room. */
const THROUGH = 0.45;
const THROUGH_OWNER = 0.9;
/** So far ahead they look for who stands in the way. */
const AHEAD = 2.2;
/** Who is about to stop counts as standing there, this many tiles before. */
const NEARLY_THERE = 1.5;
/** After so many tries to get past, they go on to the next step of their round. */
const TRIES = 6;
/** So many spots in a bottleneck are passed over before one has to do. */
const MOST_NARROW = 12;
/** Two who walk keep this far apart: behind somebody they slow down, towards somebody one of them steps to the side. */
const PASSING = 0.9;
/** Two who walk towards each other: this near one of them begins to step aside, and so far to the side. */
const MEETS = 3;
const ASIDE = 0.75;
/** Two who walk the same way and cover each other on the screen draw apart up to here. */
const DRAWN_APART = 2.4;

/** From the ground behind a seat onto it, and back. */
/** At least so long; from further off as they walk. */
const SIT_DOWN_SECONDS = 0.45;
/** How long somebody sits when the Room does not say; and the next try when somebody stands where they get up to. */
const SIT: PaintedSeconds = { from: 30, to: 75 };
const GET_UP_AGAIN = 1.5;

type Doing = 'walk' | 'stand' | 'go-in' | 'inside' | 'come-out' | 'sit-down' | 'sit' | 'get-up';

export interface Townsperson extends Walker {
    person: PaintedTownspeople['people'][number];
    doing: Doing;
    round: PaintedRound;
    /** Which step of the round they are at, or on the way to. */
    step: number;
    /** Where they stand, or will: nobody else goes there. */
    place: Spot;
    /** The door they are on the way to, in, or coming out of. */
    door: PaintedStop | null;
    /** The seat they are on the way to, or on: nobody else takes it. */
    seat: (Seat & { from: Spot }) | null;
    /** How far from the step into the door they are, in tiles; or from the ground onto the seat, 0 to 1. */
    into: number;
    /** How often there was no way past somebody. */
    tries: number;
    /** Seconds until they look at their stop again, after a talk. */
    looksBack: number;
    /** Seconds they and the owner have stood with one over the other. */
    covered: number;
    /** Seconds they have waited at a door with the owner on its step. */
    kept: number;
}

export const isOutside = (who: Townsperson) => who.doing === 'walk' || who.doing === 'stand';
export const isSeated = (who: Townsperson) => who.doing === 'sit';
/** Whether they take room on the ground: who sits does not. */
const isSeen = (who: Townsperson) => who.doing !== 'inside' && who.doing !== 'sit';

export class Day {
    readonly people: Townsperson[];
    /** One for each of `people`, in the same order. */
    private readonly walkers: PaintedTownspeople['walkers'] = [];
    private readonly stops: ReadonlyMap<string, PaintedStop>;
    private readonly doors: ReadonlyMap<string, PaintedStop>;
    /** Who has a door now: one at a time, going in or coming out. */
    private readonly users = new Map<PaintedStop, Townsperson>();
    private readonly queues = new Map<PaintedStop, Townsperson[]>();
    private isStill = false;
    /** Who stood where when this frame began. */
    private stood: Array<{ who: Walker; at: Spot }> = [];

    constructor(
        private readonly ground: Ground,
        private readonly data: PaintedTownspeople,
        private time: TimeOfDay | null,
        private readonly owner: Walker,
        /** Filled after the townspeople are there. */
        private readonly characters: readonly Walker[],
        private readonly random: () => number,
        private readonly company: Company,
        /** Whether somebody has the pictures to walk; without them they are not there. */
        private readonly walks: (look: string) => boolean = () => true,
    ) {
        this.stops = new Map(data.stops.map((one) => [one.key, one]));
        this.doors = new Map(data.doors.map((one) => [one.key, one]));
        this.people = [];
        this.join();
    }

    /** Whoever has their pictures by now and is not here yet: somewhere in their round, as when the Room opens. Returns them. */
    join(): Townsperson[] {
        const { data, owner, random, time } = this;
        const came: Townsperson[] = [];
        for (const one of data.walkers) {
            if (this.walkers.includes(one) || !this.walks(one.look ?? one.person)) continue;
            this.walkers.push(one);
            const person = data.people.find((known) => known.key === one.person)!;
            const round = one.rounds[time ?? 'none'];
            const who: Townsperson = { ...walker(one.look ?? person.key, owner.at, one.speed, 'se'), person, doing: 'inside', round, step: Math.floor(random() * round.length), place: { ...owner.at }, door: null, seat: null, into: 0, tries: 0, looksBack: 0, covered: 0, kept: 0 };
            this.people.push(who);
            came.push(who);
            if (this.isStill) this.placeStill([who]);
            else this.begin(who);
        }
        return came;
    }

    // ---- when the Room opens --------------------------------------------------------------------------------------------

    /** Somewhere in the round already: indoors, at a stop or on the way to it. */
    private begin(who: Townsperson): void {
        who.walked = this.random() * 8;
        const door = this.doorOf(who.round[who.step]);
        if (door) {
            this.putInside(who, door);
            who.wait = this.random() * this.data.inside.to;
            return;
        }
        this.putAt(who);
        if (who.doing === 'sit') {
            who.wait = this.random() * (this.data.sit ?? SIT).to;
            return;
        }
        who.wait = this.random() * this.data.stand.to;
        const before = who.round[(who.step + who.round.length - 1) % who.round.length];
        if (this.random() > ON_THE_WAY || same(before, who.round[who.step])) return;
        const path = this.ground.strollAround(this.spotOf(before), who.place, this.standing(who), ROUND[1]) ?? [];
        const all = path.reduce((sum, to, i) => sum + distance(to, i === 0 ? this.spotOf(before) : path[i - 1]), 0);
        const walking: Townsperson = { ...who, at: { ...this.spotOf(before) }, path };
        advance(walking, (this.random() * all) / who.speed);
        if (walking.path.length === 0 || this.taken(who).some((one) => distance(one, walking.at) < ROOM_TO_STAND)) return;
        this.company.leave(who);
        who.doing = 'walk';
        who.at = walking.at;
        who.path = walking.path;
        turn(who, walking.face);
    }

    private putInside(who: Townsperson, door: PaintedStop): void {
        Object.assign(who, { doing: 'inside', door, shown: 0, lift: 0, moving: false, path: [], at: { col: door.col, row: door.row }, place: { col: door.col, row: door.row } });
    }

    /** At the stop of their round, facing what it is for. */
    private putAt(who: Townsperson): void {
        who.door = null;
        if (this.takeSeat(who)) return this.sit(who);
        who.place = this.claim(who, this.spotOf(who.round[who.step]));
        Object.assign(who, { doing: 'stand', shown: 1, lift: 0, moving: false, path: [], at: { ...who.place } });
        this.lookAtStop(who);
        this.company.stop(who);
    }

    /** Before the Room is first seen: a Character has come to a spot of their own, and whoever would stand over them there, or under them, stands beside. */
    makeWayFor(at: Spot): void {
        for (const who of this.people) {
            if (who.door || who.seat || !covers(who.place, at)) continue;
            who.place = this.claim(who, this.spotOf(who.round[who.step]));
            if (who.doing === 'walk') this.walkToPlace(who);
            else if (who.doing === 'stand') {
                who.at = { ...who.place };
                this.lookAtStop(who);
            }
        }
    }

    // ---- the story and the settings ---------------------------------------------------------------------------------------

    /** They finish what they are at, then take the round of the new Time of day. */
    setTime(time: TimeOfDay | null): void {
        this.time = time;
        if (this.isStill) this.placeStill();
    }

    get still(): boolean {
        return this.isStill;
    }

    /** With reduced motion each stands at the first stop of their round; who has none is indoors. */
    set still(still: boolean) {
        if (still === this.isStill) return;
        this.isStill = still;
        if (still) this.company.rest();
        if (still) this.placeStill();
        else for (const who of this.people) who.wait = this.random() * (who.doing === 'inside' ? this.data.inside : who.doing === 'sit' ? (this.data.sit ?? SIT) : this.data.stand).to;
    }

    private placeStill(some: readonly Townsperson[] = this.people): void {
        if (some === this.people) {
            this.users.clear();
            this.queues.clear();
        }
        // Everybody goes first, so nobody keeps a place they are leaving.
        for (const who of some) {
            this.leaveSeat(who);
            who.round = this.roundOf(who);
            who.step = Math.max(0, who.round.findIndex((one) => 'stop' in one));
            this.putInside(who, this.doorOf(who.round[who.step]) ?? this.data.doors[0]);
        }
        for (const who of some) if ('stop' in who.round[who.step]) this.putAt(who);
    }

    // ---- where things are -------------------------------------------------------------------------------------------------

    private roundOf(who: Townsperson): PaintedRound {
        return this.walkers[this.people.indexOf(who)].rounds[this.time ?? 'none'];
    }

    private doorOf(step: PaintedRoundStep): PaintedStop | null {
        return 'door' in step ? this.doors.get(step.door)! : null;
    }

    private spotOf(step: PaintedRoundStep): PaintedStop {
        return 'door' in step ? this.doors.get(step.door)! : this.stops.get(step.stop)!;
    }

    private seconds({ from, to }: PaintedSeconds): number {
        return from + this.random() * (to - from);
    }

    /** Where the others stand or will stand. */
    private taken(who: Townsperson): Spot[] {
        const out = [this.owner.at];
        for (const one of this.people) {
            if (one === who || !isSeen(one)) continue;
            out.push(one.place);
            if (!one.moving) out.push(one.at);
        }
        for (const one of this.characters) out.push(one.path.at(-1) ?? one.at);
        return out;
    }

    /** Where somebody stands, will in a moment, or goes in and out: whom a way goes around. */
    private standing(who: Walker): Spot[] {
        return this.standers().flatMap((one) => (one.who === who ? [] : [one.at]));
    }

    private standers(): Array<{ who: Walker; at: Spot }> {
        const out: Array<{ who: Walker; at: Spot }> = this.owner.moving ? [] : [{ who: this.owner, at: this.owner.at }];
        for (const who of this.people) {
            if (!isSeen(who)) continue;
            if (!isOutside(who)) out.push({ who, at: who.seat?.from ?? who.door! });
            else if (!who.moving) out.push({ who, at: who.at });
            else if (distance(who.at, who.place) < NEARLY_THERE) out.push({ who, at: who.place });
        }
        for (const who of this.characters) out.push({ who, at: who.moving ? (who.path.at(-1) ?? who.at) : who.at });
        return out;
    }

    /** Whether nobody stands on or beside the straight way to a spot. */
    isFree(who: Walker, to: Spot): boolean {
        return this.standing(who).every((one) => fromLine(one, who.at, to) >= ROUND[3]);
    }

    /** Whether somebody stands on the next stretch of their path. */
    inTheWay(who: Walker): boolean {
        for (const { who: other, at: one } of this.stood) {
            if (other === who) continue;
            const now = distance(one, who.at);
            if (now > AHEAD + ROOM_TO_STAND) continue;
            // Who is that near already is left behind, not walked round.
            const near = Math.min(other === this.owner ? THROUGH_OWNER : THROUGH, now - 0.02);
            let from = who.at;
            let left = AHEAD;
            for (const to of who.path) {
                const far = distance(from, to);
                const until = far > left ? { col: from.col + ((to.col - from.col) * left) / far, row: from.row + ((to.row - from.row) * left) / far } : to;
                if (fromLine(one, from, until) < near) return true;
                if ((left -= far) <= 0) break;
                from = to;
            }
        }
        return false;
    }

    /**
     * The spot itself, or the nearest free one, where the others still get past: beside everybody, and at a stop clear of the
     * doors. `clear` may ask for less.
     */
    private claim(who: Townsperson, to: Spot, more: (spot: Spot) => boolean = () => true, clear = apart): Spot {
        return this.freeSpot(who, to, more, clear) ?? this.ground.nearest(to) ?? who.at;
    }

    /** In front of a door, near enough to be next; the step itself is for whose turn it is. Null when it is full there. */
    private spotBefore(who: Townsperson, door: PaintedStop): Spot | null {
        return this.freeSpot(who, ahead(door, opposite(door.face), 1.5), (spot) => distance(spot, door) >= CLEAR_OF_STEP && distance(spot, door) < AT_DOOR - 0.1, apart);
    }

    private freeSpot(who: Townsperson, to: Spot, more: (spot: Spot) => boolean, clear: (a: Spot, b: Spot) => boolean): Spot | null {
        const taken = this.taken(who);
        // A stop beside a door may be used, but nobody stands nearer to the door than that.
        const steps = who.door ? [] : this.data.doors.map((door) => ({ door, least: Math.min(CLEAR_OF_STEP, distance(to, door)) }));
        const free = (spot: Spot) => more(spot) && steps.every(({ door, least }) => distance(spot, door) >= least) && taken.every((one) => clear(one, spot));
        const narrow: Spot[] = [];
        for (;;) {
            const spot = this.ground.nearest(to, (one) => free(one) && !narrow.some((other) => other.col === one.col && other.row === one.row));
            if (!spot) return null;
            if (narrow.length === MOST_NARROW || !this.ground.isNarrow(spot)) return spot;
            narrow.push(spot);
        }
    }

    private lookAtStop(who: Townsperson): void {
        turn(who, this.faceAt(who, who.at));
    }

    /** The way they look at the stop they are at, from there. */
    private faceAt(who: Townsperson, at: Spot): Face {
        const stop = this.spotOf(who.round[who.step]);
        // Beside the stop, they still look at what it is for.
        const thing = ahead(stop, stop.face, THING_AHEAD);
        return distance(at, stop) < 0.3 ? stop.face : (faceOf(thing.col - at.col, thing.row - at.row) ?? stop.face);
    }

    // ---- the round ----------------------------------------------------------------------------------------------------------

    /** Goes on to the next step of the round. */
    private next(who: Townsperson): void {
        const now = who.round[who.step];
        const round = this.roundOf(who);
        who.step = round === who.round ? (who.step + 1) % round.length : 0;
        who.round = round;
        // The last step may be the first one again: then they stay.
        if (same(now, round[who.step])) who.wait = this.seconds('door' in now ? this.data.inside : this.data.stand);
        else if (who.doing !== 'inside') this.head(who);
    }

    /** Sets out for the step of the round they are at. */
    private head(who: Townsperson): void {
        this.leaveDoor(who);
        this.leaveSeat(who);
        who.doing = 'walk';
        who.kept = 0;
        // Nobody joins a crowd before a door: they see to the rest of their round first.
        for (let k = 0; k < who.round.length; k++, who.step = (who.step + 1) % who.round.length) {
            who.door = this.doorOf(who.round[who.step]);
            const place = who.door ? this.spotBefore(who, who.door) : (this.takeSeat(who)?.from ?? this.claim(who, this.spotOf(who.round[who.step])));
            if (!place) continue;
            who.place = place;
            return void this.walkToPlace(who);
        }
        // All doors, and all full: a tile from the others will do.
        const door = this.doorOf(who.round[who.step])!;
        who.door = door;
        who.place = this.claim(who, ahead(door, opposite(door.face), 1.5), (spot) => distance(spot, door) >= CLEAR_OF_STEP, (a, b) => distance(a, b) >= ROOM_TO_STAND);
        this.walkToPlace(who);
    }

    /** Finds the way to their place round whoever stands; false when there is none now. */
    private walkToPlace(who: Townsperson): boolean {
        const standing = this.standing(who);
        const { seat, door, place } = who;
        who.ends = seat ? faceOf(seat.col - place.col, seat.row - place.row) : door ? (place === door ? door.face : faceOf(door.col - place.col, door.row - place.row)) : this.faceAt(who, place);
        for (const far of ROUND) {
            const way = this.ground.strollAround(who.at, who.place, standing, far, who.ends);
            if (!way) continue;
            who.path = way;
            who.tries = 0;
            return true;
        }
        who.path = [];
        who.moving = false;
        who.wait = TRY_AGAIN;
        who.tries++;
        return false;
    }

    private leaveDoor(who: Townsperson): void {
        for (const [door, user] of this.users) if (user === who) this.users.delete(door);
        for (const queue of this.queues.values()) {
            const at = queue.indexOf(who);
            if (at >= 0) queue.splice(at, 1);
        }
    }

    /** Asks for the door, in the order they came. True once it is theirs. */
    private hasDoor(who: Townsperson, door: PaintedStop): boolean {
        const user = this.users.get(door);
        if (user) return user === who;
        const queue = this.queues.get(door) ?? [];
        this.queues.set(door, queue);
        if (!queue.includes(who)) queue.push(who);
        if (queue.find((one) => !one.held) !== who || distance(this.owner.at, door) < ROOM_TO_STAND) return false;
        if (this.people.some((one) => one !== who && isSeen(one) && distance(one.at, door) < ROOM_TO_STAND)) return false;
        queue.splice(queue.indexOf(who), 1);
        this.users.set(door, who);
        return true;
    }

    // ---- at a table ---------------------------------------------------------------------------------------------------------

    /** A free seat at the table of the step they are at, theirs from now on. */
    private takeSeat(who: Townsperson): (Seat & { from: Spot }) | null {
        const step = who.round[who.step];
        if (!('stop' in step) || step.sit === undefined) return null;
        const taken = this.taken(who);
        who.seat = this.company.freeSeat(step.sit, who.look, (from) => !covers(from, this.owner.at) && taken.every((one) => distance(one, from) >= ROOM_TO_STAND));
        if (who.seat) who.seat.by = who;
        return who.seat;
    }

    private leaveSeat(who: Townsperson): void {
        this.company.leave(who);
        if (!who.seat) return;
        who.seat.by = null;
        who.seat = null;
    }

    private sit(who: Townsperson): void {
        Object.assign(who, { doing: 'sit', shown: 1, lift: 0, path: [], into: 1 });
        this.company.take(who, who.seat!);
        who.place = { ...who.at };
        turn(who, who.seat!.face);
        who.wait = this.seconds(this.data.sit ?? SIT);
    }

    private seated(who: Townsperson, seconds: number): void {
        if (who.held) return;
        who.wait -= seconds;
        if (who.wait > 0 || isBusy(who.stay)) return;
        const round = this.roundOf(who);
        if (round === who.round && same(round[who.step], round[(who.step + 1) % round.length])) who.wait = this.seconds(this.data.sit ?? SIT);
        else if (this.taken(who).some((one) => distance(one, who.seat!.from) < ROOM_TO_STAND)) who.wait = GET_UP_AGAIN;
        else {
            who.doing = 'get-up';
            this.company.leave(who);
            who.on = who.seat!.on ?? null;
            who.place = { ...who.seat!.from };
            turn(who, opposite(who.seat!.face));
        }
    }

    /** Onto the seat, or off it. */
    private toSeat(who: Townsperson, seconds: number): void {
        const { from, on } = who.seat!;
        const down = who.doing === 'sit-down';
        const takes = Math.max(SIT_DOWN_SECONDS, distance(from, who.seat!) / STROLL);
        who.into = Math.min(1, Math.max(0, who.into + ((down ? 1 : -1) * seconds) / takes));
        who.at = { col: from.col + (who.seat!.col - from.col) * who.into, row: from.row + (who.seat!.row - from.row) * who.into };
        who.on = who.into > 0.5 ? (on ?? null) : null;
        who.moving = true;
        who.walked += (seconds / takes) * distance(from, who.seat!);
        if (down && who.into === 1) this.sit(who);
        else if (!down && who.into === 0) {
            who.moving = false;
            who.doing = 'stand';
            this.leaveSeat(who);
            this.next(who);
        }
    }

    // ---- a frame ------------------------------------------------------------------------------------------------------------

    step(seconds: number): void {
        this.stood = this.standers();
        this.company.step(seconds, this.time === 'night');
        for (const who of this.people) this.live(who, seconds);
        // Whoever came out has gone on: the next one's turn.
        for (const [door, who] of this.users) if (who.door !== door && distance(who.at, door) >= ROOM_TO_STAND) this.users.delete(door);
    }

    private live(who: Townsperson, seconds: number): void {
        switch (who.doing) {
            case 'inside':
                return this.inside(who, seconds);
            case 'go-in':
            case 'come-out':
                return this.fade(who, seconds);
            case 'stand':
                return this.stand(who, seconds);
            case 'sit':
                return this.seated(who, seconds);
            case 'sit-down':
            case 'get-up':
                return this.toSeat(who, seconds);
            default:
                return this.walk(who, seconds);
        }
    }

    private inside(who: Townsperson, seconds: number): void {
        who.wait -= seconds;
        if (who.wait > 0) return;
        const door = who.door!;
        if (same(who.round[who.step], { door: door.key })) this.next(who);
        // Who stays has a new wait; the others are at the next step already, and wait for the door.
        if (who.wait > 0 || !this.hasDoor(who, door)) return;
        who.doing = 'come-out';
        this.goInto(who, door, (DOORWAYS[door.key] ?? DOORWAY).tiles);
        turn(who, opposite(door.face));
    }

    /** So many tiles from the step into the door, up its stair if it has one. They fade on the last stretch only. */
    private goInto(who: Townsperson, door: PaintedStop, into: number): void {
        const { tiles, fade = FADE_SECONDS, steps = [] } = DOORWAYS[door.key] ?? DOORWAY;
        who.into = into;
        who.at = ahead(door, door.face, into);
        who.shown = Math.min(1, (tiles - into) / speedAt(who, door) / fade);
        const next = steps.findIndex(([far]) => far > into);
        const [from, to] = [steps[(next < 0 ? steps.length : next) - 1] ?? [0, 0], steps[next]];
        who.lift = to ? from[1] + ((to[1] - from[1]) * (into - from[0])) / (to[0] - from[0]) : from[1];
    }

    private fade(who: Townsperson, seconds: number): void {
        const door = who.door!;
        const goingIn = who.doing === 'go-in';
        const { tiles } = DOORWAYS[door.key] ?? DOORWAY;
        const speed = speedAt(who, door);
        this.goInto(who, door, Math.min(tiles, Math.max(0, who.into + (goingIn ? seconds : -seconds) * speed)));
        who.moving = true;
        // Already walking when they are out.
        who.pace = 1;
        who.walked += seconds * speed;
        if (goingIn && who.into === tiles) {
            this.leaveDoor(who);
            this.putInside(who, door);
            who.wait = this.seconds(this.data.inside);
        } else if (!goingIn && who.into === 0) {
            who.moving = false;
            this.head(who);
            // Still theirs until they are out of the way.
            this.users.set(door, who);
        }
    }

    private stand(who: Townsperson, seconds: number): void {
        who.moving = false;
        if (who.held) {
            who.looksBack = LOOKS_BACK;
            return;
        }
        if (who.looksBack > 0 && (who.looksBack -= seconds) <= 0) this.lookAtStop(who);
        who.wait -= seconds;
        if (this.stepAside(who, seconds)) return;
        if (who.wait <= 0 && !isBusy(who.stay)) this.next(who);
    }

    /** The owner has stopped on top of them, or for a while so that one hides the other: they make room. */
    private stepAside(who: Townsperson, seconds: number): boolean {
        const { owner } = this;
        who.covered = !owner.moving && covers(who.at, owner.at) ? who.covered + seconds : 0;
        if (owner.moving || (distance(who.at, owner.at) >= ON_TOP && who.covered < MAKE_ROOM)) return false;
        who.covered = 0;
        who.place = this.claim(who, who.at, (spot) => distance(spot, owner.at) >= 1.3);
        this.company.leave(who);
        who.doing = 'walk';
        this.walkToPlace(who);
        return true;
    }

    /** How much of their speed they walk at, with regard to the others who walk; may put a step to the side in their path. */
    private pace(who: Townsperson): number {
        const way = heading(who);
        const mine = this.people.indexOf(who);
        let pace = 1;
        this.people.forEach((other, i) => {
            if (other === who || !other.moving || other.path.length === 0 || !isOutside(other)) return;
            const [cols, rows] = [other.at.col - who.at.col, other.at.row - who.at.row];
            if (Math.abs(cols) > MEETS || Math.abs(rows) > MEETS) return;
            const far = Math.hypot(cols, rows);
            if (far > MEETS) return;
            const its = heading(other);
            const front = cols * way.col + rows * way.row;
            const along = way.col * its.col + way.row * its.row;
            if (along > 0.5) {
                if (far > DRAWN_APART) return;
                // Each before the other where their ways cross: one of them goes first, or they would creep along together.
                const both = front > 0.05 && cols * its.col + rows * its.row < -0.05;
                if ((far < PASSING || covers(who.at, other.at)) && (both ? mine > i : front > 0.05 || (front > -0.05 && mine > i))) pace = Math.min(pace, (0.35 * other.speed) / who.speed);
            } else if (along < -0.5 && mine > i && front > 0 && Math.abs(cols * -way.row + rows * way.col) < 0.6) {
                // To their own right, and past.
                const on = Math.max(0.5, far / 2 - 0.1);
                const beside = { col: who.at.col - way.row * ASIDE + way.col * on, row: who.at.row + way.col * ASIDE + way.row * on };
                const past = { col: beside.col + way.col * 0.8, row: beside.row + way.row * 0.8 };
                if (distance(who.at, who.path[0]) > on + 1.5 && this.ground.clear(who.at, beside) && this.ground.clear(beside, past) && this.ground.clear(past, who.path[0])) {
                    const straight = who.path;
                    who.path = [beside, past, ...straight];
                    if (this.inTheWay(who)) who.path = straight;
                }
            }
        });
        return pace;
    }

    private walk(who: Townsperson, seconds: number): void {
        const { owner } = this;
        const { door } = who;
        if (who.held) {
            who.moving = false;
            return;
        }
        if (door && who.place !== door && distance(who.at, door) < AT_DOOR && this.hasDoor(who, door)) {
            who.place = door;
            who.wait = 0;
            this.walkToPlace(who);
        }
        // The owner has stopped where they were going to stand.
        if (who.path.length > 0 && who.place !== door && !owner.moving && covers(who.place, owner.at)) this.head(who);
        if (who.path.length > 0) {
            const far = distance(who.at, owner.at);
            // Stops short of an owner who walks; a step away from them is always free.
            if (owner.moving && far < ROOM_TO_STAND + who.speed * seconds && distance(who.path[0], owner.at) < far) {
                who.path = [];
                who.moving = false;
                who.wait = TRY_AGAIN;
                return;
            }
            // Somebody has stopped on the way: round them. On the very spot: to another one beside it.
            if (this.inTheWay(who)) {
                if (this.standing(who).some((one) => distance(one, who.place) < THROUGH_OWNER)) this.head(who);
                else this.walkToPlace(who);
                if (who.path.length === 0) return;
            }
            stroll(who, seconds, this.pace(who), who.place !== door);
            return;
        }
        who.moving = false;
        if (distance(who.at, who.place) > 0.05) {
            // Something came in between: the owner, or a talk.
            who.wait -= seconds;
            if (who.wait > 0) return;
            if (who.tries < TRIES) this.head(who);
            else {
                who.tries = 0;
                who.step = (who.step + 1) % who.round.length;
                this.head(who);
            }
            return;
        }
        if (door && who.place === door) {
            turn(who, door.face);
            who.doing = 'go-in';
            who.into = 0;
        } else if (who.seat) {
            turn(who, who.seat.face);
            who.doing = 'sit-down';
            who.into = 0;
        } else if (door) {
            turnTo(who, door);
            if (this.stepAside(who, seconds)) return;
            who.kept = distance(this.owner.at, door) < ROOM_TO_STAND ? who.kept + seconds : 0;
            if (who.kept > DOOR_TAKEN) this.next(who);
        } else {
            who.doing = 'stand';
            who.at = { ...who.place };
            who.wait = this.seconds(this.data.stand);
            this.lookAtStop(who);
            const step = who.round[who.step];
            this.company.stop(who, 'stop' in step ? step.act : undefined);
        }
    }
}

/** Whether two may stand there: a tile between them on the ground, and neither over the other on the screen. */
export function apart(a: Spot, b: Spot): boolean {
    const [cols, rows] = [a.col - b.col, a.row - b.row];
    return Math.hypot(cols, rows) >= ROOM_TO_STAND && (Math.abs(cols - rows) >= BESIDE || Math.abs(cols + rows) >= BEHIND);
}

/** Whether most of one is behind the other on the screen. */
export function covers(a: Spot, b: Spot): boolean {
    const [cols, rows] = [a.col - b.col, a.row - b.row];
    return Math.abs(cols - rows) < 1 && Math.abs(cols + rows) < 4;
}

/** Which way they walk, of length 1. */
function heading(who: Walker): Spot {
    const to = who.path[0] ?? who.at;
    const far = distance(to, who.at) || 1;
    return { col: (to.col - who.at.col) / far, row: (to.row - who.at.row) / far };
}

const same = (a: PaintedRoundStep, b: PaintedRoundStep) => ('door' in a ? 'door' in b && a.door === b.door : 'stop' in b && a.stop === b.stop && a.sit === b.sit && a.act === b.act);

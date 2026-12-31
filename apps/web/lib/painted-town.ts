import { apart, covers, Day, isOutside, MAKE_ROOM, Townsperson } from './painted-day';
import { closedDoorWords, distance, faceOf, fromLine, Ground, InReach, labelled, PaintedDoor, PaintedRoomData, PaintedRoomInChat, PaintedStanding, PaintedUse, Spot } from './painted-room';
import { firstWay } from './world-map';
import { shortNames } from './short-name';
import { advance, ON_TOP, ROOM_TO_STAND, turn, turnTo, Walker, walker } from './painted-walker';

// Everyone who walks in a painted Room and what the owner can use there (brief 2026-12-29-valcrest-painted-room-brief,
// sections 3 to 6): plain data and one `step` a frame, no React and no drawing. Where the townspeople go is painted-day.
// Coins, the rose and where townspeople went are gone with it: nothing here is saved or sent but the spots (`spots`).

/** Tiles a second. */
const OWNER_SPEED = 4.3;
const CHARACTER_SPEED = 1.7;
/** With no saved spot, a Character starts this near the owner. */
const FIRST_SPOT = 8;
/** Whoever stands on a spot of their own strolls this far from it. */
const HOME = 1;
/** A letter badge on such a spot is up where a face would be: a counter hides one that lies on the ground. In px of the drawing. */
const BADGE_UP = 34;
/** So many tiles' walk from it is theirs: all behind their counter, and not before it. Nobody else is put there or strolls there. */
const OWN_GROUND = 3.5;
/** Whoever is behind a closed counter is talked to from this far from their spot; the owner gets within 3 tiles of it. */
const ACROSS = 4;
/** A label over a Character is this far above their feet, in px of the drawing. */
const OVER_HEAD = 78;
/** On a door's step, near enough: the ground's half tile beside it counts. */
const AT_STEP = 0.36;
/** How often a held key or pad moves a tile with reduced motion. */
const JUMP_SECONDS = 0.16;

export interface CharacterWalker extends Walker {
    id: number;
    name: string;
    /** Seconds they and the owner have stood with one over the other. */
    covered: number;
    /** On the way to a spot beside the owner. */
    aside: boolean;
    /** The spot the Room keeps for them, while they stand there. */
    home: Spot | null;
    /** The ground that is theirs alone, while they are behind a closed counter. */
    behind: Ground | null;
}

const sameName = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

export type OpenDoor = PaintedDoor & { toPlaceId: number; open: boolean };

export type DoorWay = Extract<Usable, { kind: 'door' }>;

/** Something the owner can use; there is one object a door, a thing and a townsperson for as long as the Room is open. */
export type Usable =
    | { kind: 'door'; door: OpenDoor; reach: number; height: number }
    | { kind: 'thing'; use: PaintedUse; reach: number; height: number }
    | { kind: 'person'; who: Townsperson; reach: number; height: number }
    /** Behind a closed counter; whoever is on the owner's own ground is only in the way. */
    | { kind: 'character'; who: CharacterWalker; called: string; home: Spot; reach: number; height: number };

export interface Said {
    name: string;
    line: string;
    more: string | null;
    /** A Character: what they say is in the Chat. */
    inChat?: boolean;
}

export interface TownEvents {
    say(said: Said): void;
    enter(door: OpenDoor): void;
    /** The owner has come to a stop, or was put down somewhere. */
    stopped(): void;
    effect(kind: 'splash' | 'hearts', at: Spot): void;
}

/** What the hands ask for right now: a direction on the ground, not yet of length 1. */
export interface Push {
    cols: number;
    rows: number;
}

const DOOR_LABEL_HEIGHT = 96;
const doorWay = (door: PaintedDoor, toPlaceId: number, open: boolean): DoorWay => ({ kind: 'door', door: { ...door, toPlaceId, open }, reach: door.reach, height: DOOR_LABEL_HEIGHT });

export class Town {
    readonly ground: Ground;
    /** The ground without what is somebody's own: all there is for whoever has no such spot, but the owner. */
    private readonly shared: Ground;
    /** And without what a thing hides: where the Characters go in a Room that says where they stand. */
    private readonly inSight: Ground;
    readonly owner: Walker;
    readonly people: readonly Townsperson[];
    readonly characters: CharacterWalker[] = [];
    private readonly day: Day;
    readonly doors: DoorWay[];
    /** The Places a door towards the story leads to, the best first (lib/world-map). */
    towards: readonly number[] = [];
    readonly things: Usable[];
    private readonly persons: Usable[];
    /** The Characters behind a closed counter. */
    readonly across: Extract<Usable, { kind: 'character' }>[];
    /** What has the label. */
    current: Usable | null = null;
    /** The talk box is open, or the owner is on the way out: nobody walks them. */
    busy = false;
    rose = false;
    private goal: Usable | null = null;
    /** How often the owner used each thing, by its key. */
    readonly used = new Map<string, number>();
    /** What is left of a short tap on the pad, in tiles. */
    private tap: { push: Push; left: number } | null = null;
    private jumpIn = 0;
    /** Where the owner stood when the Room opened, and whether they have left it since. */
    private readonly opened: Spot;
    stepped = false;

    constructor(
        readonly data: PaintedRoomData,
        inChat: PaintedRoomInChat,
        start: { owner: Spot | null; from: number | null; characters: ReadonlyArray<{ id: number; name: string; at: Spot | null; look: string }>; hidden?: (spot: Spot) => boolean },
        private readonly events: TownEvents,
        private readonly random: () => number = Math.random,
    ) {
        this.ground = new Ground(data.ground);
        this.doors = [...data.doors, ...inChat.doors.flatMap((one) => one.door ?? [])].flatMap((door) => {
            const leads = inChat.doors.find((one) => one.key === door.key);
            // A door to a Place this Story has not got is painted wall.
            if (!leads || leads.toPlaceId === null) return [];
            return [doorWay(door, leads.toPlaceId, leads.open)];
        });
        this.things = data.uses.map((use) => ({ kind: 'thing', use, reach: use.reach, height: use.labelHeight }));

        const cameThrough = start.from === null ? undefined : this.doors.find((one) => one.kind === 'door' && one.door.toPlaceId === start.from);
        const saved = start.owner && this.ground.isGround(start.owner) ? { ...start.owner, face: data.start.face } : null;
        const stand = cameThrough?.kind === 'door' ? cameThrough.door.step : (saved ?? data.start);
        this.owner = walker('owner', stand, OWNER_SPEED, stand.face);
        this.opened = this.owner.at;

        const clearOfOwner = (spot: Spot) => apart(spot, this.owner.at);
        const { standing = [] } = data;
        const owned = standing.filter((spot) => spot.for !== undefined);
        // What the townspeople come for stays theirs too, such as a board at the counter's end.
        const atStop = (spot: Spot) => data.townspeople.stops.some((stop) => distance(stop, spot) < ROOM_TO_STAND);
        const grounds = new Map(owned.map((own) => [own, own.rows ? new Ground({ ...data.ground, rows: own.rows }) : this.ground.around(own, OWN_GROUND).without(atStop)]));
        const taken = owned.flatMap((own) => (own.rows ? [] : [grounds.get(own)!]));
        this.shared = taken.length === 0 ? this.ground : this.ground.without((spot) => taken.some((one) => one.isGround(spot)));
        this.inSight = standing.length > 0 && start.hidden ? this.shared.without(start.hidden) : this.shared;
        this.day = new Day(this.shared, data.townspeople, inChat.timeOfDay, this.owner, this.characters, random);
        this.people = this.day.people;
        this.persons = this.people.map((who) => ({ kind: 'person', who, reach: data.townspeople.reach, height: data.townspeople.labelHeight }));
        const ownOf = (name: string) => owned.find((spot) => sameName(spot.for!, name));
        // Where the Room names good spots: whoever has a saved one, then whoever has one of their own, then the others.
        const turnOf = (one: { name: string; at: Spot | null }) => (standing.length === 0 || one.at ? 0 : ownOf(one.name) ? 1 : 2);
        const good = standing.filter((spot) => spot.for === undefined);
        // No further to a side of the screen than the good spots are, which are all in the first view.
        const across = good.map((spot) => spot.col - spot.row);
        const between = ({ col, row }: Spot) => col - row >= Math.min(...across) && col - row <= Math.max(...across);
        for (const one of [...start.characters].sort((a, b) => turnOf(a) - turnOf(b))) {
            const free = (spot: Spot) => clearOfOwner(spot) && this.roomBeside(spot);
            const own = ownOf(one.name);
            const behind = own?.rows ? grounds.get(own)! : null;
            const saved = one.at && (behind?.isGround(one.at) ? this.roomOn(one.at) : this.ground.isGround(one.at) && free(one.at)) ? one.at : null;
            const at =
                saved ??
                // Beside it only when the owner or a saved spot is on it.
                (own && grounds.get(own)!.nearest(own, (spot) => this.roomOn(spot))) ??
                good.find((spot) => this.ground.isGround(spot) && free(spot)) ??
                // With somebody before every good spot: beside one, not anywhere.
                this.inSight.best((spot) => (between(spot) && free(spot) ? Math.min(...good.map((one) => distance(one, spot))) : Infinity)) ??
                this.somewhere(this.inSight, (spot) => free(spot) && distance(spot, this.owner.at) <= FIRST_SPOT) ??
                // A small room with many in it: a tile from everybody will do, and nobody is left out.
                this.inSight.nearest(this.owner.at, (spot) => this.roomOn(spot) && this.people.every((other) => !isOutside(other) || (distance(other.at, spot) >= ROOM_TO_STAND && distance(other.place, spot) >= ROOM_TO_STAND))) ??
                this.shared.nearest(this.owner.at, free);
            if (!at) continue;
            const home = own && grounds.get(own)!.isGround(at) ? { col: own.col, row: own.row } : null;
            // The way the Room says, also when it is their saved spot by now.
            const face = home ? own!.face : (standing.find((spot) => distance(spot, at) < 0.01)?.face ?? 'se');
            this.characters.push({ ...walker(one.look, at, CHARACTER_SPEED, face), wait: 2 + this.random() * 3, id: one.id, name: one.name, covered: 0, aside: false, home, behind: home && behind, lift: home && one.look.startsWith('letter-') ? BADGE_UP : 0 });
        }
        const order = start.characters.map((one) => one.id);
        this.characters.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        const called = shortNames(start.characters);
        this.across = this.characters.flatMap((who) => (who.behind && who.home ? [{ kind: 'character', who, called: called.get(who.id) ?? who.name, home: who.home, reach: ACROSS, height: OVER_HEAD }] : []));
    }

    /** Whether whoever stands on a spot is clear of every other Character, and of where the townspeople are and will stand. */
    private roomBeside(spot: Spot, who?: Walker): boolean {
        return this.characters.every((other) => other === who || apart(other.path.at(-1) ?? other.at, spot)) && this.people.every((other) => !isOutside(other) || (apart(other.place, spot) && apart(other.at, spot)));
    }

    /** Whether neither the owner nor a Character is on a spot. Townspeople are never on somebody's own ground, and before the counter they are no reason to leave it. */
    private roomOn(spot: Spot): boolean {
        return [this.owner, ...this.characters].every((one) => distance(one.at, spot) >= ROOM_TO_STAND);
    }

    get reduced(): boolean {
        return this.day.still;
    }

    set reduced(reduced: boolean) {
        this.day.still = reduced;
    }

    private somewhere(ground: Ground, allowed: (spot: Spot) => boolean): Spot | null {
        return ground.best((spot) => (allowed(spot) ? this.random() : Infinity));
    }

    /** Whoever is out of doors, the owner first. */
    get everyone(): Walker[] {
        return [this.owner, ...this.people.filter((one) => one.shown > 0), ...this.characters];
    }

    /** Where the owner and the Characters stand, as the API takes a spot: a half tile of the ground. */
    spots(owner: Spot = this.owner.at): { owner: Spot; characters: Array<{ characterId: number } & Spot> } {
        const saved = (at: Spot, ground = this.ground) => ground.nearest(at) ?? at;
        return { owner: saved(owner), characters: this.characters.map((one) => ({ characterId: one.id, ...saved(one.at, one.behind ?? this.ground) })) };
    }

    spotOf(usable: Usable): Spot {
        return usable.kind === 'door' ? usable.door : usable.kind === 'thing' ? usable.use : usable.who.at;
    }

    /** The door named at first look: towards the story, else the first open one; null when none is open. */
    get wayOut(): DoorWay | null {
        const door = firstWay(this.doors.map((one) => one.door), this.towards);
        return this.doors.find((one) => one.door === door) ?? null;
    }

    /** The owner's way to a door's step, from where they stand. */
    wayTo({ step }: OpenDoor): Spot[] {
        return [this.owner.at, ...this.ground.route(this.owner.at, step)];
    }

    label(usable: Usable): string {
        if (usable.kind === 'door') return usable.door.open ? usable.door.label : `${usable.door.place} (closed)`;
        if (usable.kind === 'thing') return usable.use.label;
        if (usable.kind === 'character') return `Talk to ${usable.called}`;
        return `${this.rose ? 'Give the rose to' : 'Talk to'} ${usable.who.person.called}`;
    }

    /** The story moved on while the Room was open: its doors, and the townspeople's day. */
    follow(inChat: PaintedRoomInChat): void {
        this.day.setTime(inChat.timeOfDay);
        for (const one of this.doors) one.door.open = inChat.doors.find((door) => door.key === one.door.key)?.open ?? one.door.open;
        // One the Chat was not told of when the Room opened.
        for (const { key, toPlaceId, open, door } of inChat.doors) if (door && toPlaceId !== null && !this.doors.some((one) => one.door.key === key)) this.doors.push(doorWay(door, toPlaceId, open));
    }

    /** The townspeople who can be talked to now: nobody at a door, or indoors. */
    private get outside(): Usable[] {
        return this.persons.filter((one) => one.kind === 'person' && isOutside(one.who));
    }

    /** What somebody is to the owner; undefined for a Character who is only in the way. */
    usableOf(who: Walker): Usable | undefined {
        return [...this.outside, ...this.across].find((one) => (one.kind === 'person' || one.kind === 'character') && one.who === who);
    }

    /** The nearest townsperson with that name; undefined while they are all indoors. */
    personNamed(name: string): Usable | undefined {
        const far = (one: Usable) => distance(this.spotOf(one), this.owner.at);
        return this.outside.filter((one) => one.kind === 'person' && one.who.person.name === name).sort((a, b) => far(a) - far(b))[0];
    }

    // ---- what the owner does ------------------------------------------------------------------------------------

    private forget(): void {
        if (this.goal?.kind === 'person') this.goal.who.held = false;
        this.goal = null;
        this.owner.path = [];
        this.tap = null;
    }

    /** Walks to the nearest spot to `to` that somebody can stand on. Returns that spot. */
    walkTo(to: Spot): Spot | null {
        if (this.busy) return null;
        this.forget();
        const taken = this.everyone.filter((one) => one !== this.owner && !one.moving);
        const spot = this.ground.nearest(to, (one) => taken.every((other) => distance(other.at, one) >= ON_TOP));
        if (spot) this.go(spot);
        return spot;
    }

    /** Walks to a door's step, or to a thing or a townsperson, and uses it. Returns where to. */
    walkToUse(usable: Usable): Spot | null {
        if (this.busy) return null;
        this.forget();
        const { owner } = this;
        this.goal = usable;
        if (usable.kind === 'door') {
            this.go(this.ground.nearest(usable.door.step) ?? usable.door.step);
            return usable.door.step;
        }
        if (usable.kind === 'character') {
            // To the counter, right before them.
            const taken = this.everyone.filter((one) => one !== owner && !one.moving);
            const before = this.ground.nearest(usable.home, (one) => distance(one, usable.home) < usable.reach && taken.every((other) => distance(other.at, one) >= ROOM_TO_STAND));
            if (before) this.go(before);
            else this.goal = null;
            return before && usable.who.at;
        }
        const target = this.spotOf(usable);
        if (usable.kind === 'person') {
            usable.who.held = true;
            usable.who.path = [];
        }
        const least = usable.kind === 'person' ? ROOM_TO_STAND : 0;
        const from = distance(target, owner.at);
        const near = (far: number) => far >= least && far <= usable.reach * 0.92;
        // Straight before or behind somebody, one of the two covers the other: beside them, if there is room.
        const covered = (one: Spot) => usable.kind === 'person' && Math.abs(one.col - one.row - (target.col - target.row)) < 1.4;
        if (near(from) && !covered(owner.at) && this.ground.isGround(owner.at)) {
            this.arrive();
            return target;
        }
        // On the near side of it.
        const spot = this.ground.best((one) => (near(distance(one, target)) ? distance(one, owner.at) + (covered(one) ? 10 : 0) : Infinity));
        if (spot) this.go(spot);
        return spot ? target : null;
    }

    private go(spot: Spot): void {
        const { owner } = this;
        if (this.reduced) {
            turnTo(owner, spot);
            owner.at = { ...spot };
            this.arrive();
            return;
        }
        // Round whoever stands there, when there is room.
        const standing = this.everyone.filter((one) => one !== owner && !one.moving).map((one) => one.at);
        owner.path = this.ground.routeAround(owner.at, spot, standing, ROOM_TO_STAND * 0.95) ?? this.ground.route(owner.at, spot);
        if (owner.path.length === 0) this.arrive();
    }

    private arrive(): void {
        const { goal } = this;
        this.goal = null;
        this.look();
        this.events.stopped();
        if (goal) this.useHere(goal);
    }

    /** Uses what is in reach. A door is used from its step, so the owner walks onto that first. */
    use(usable: Usable): void {
        if (this.busy) return;
        if (usable.kind === 'door' && distance(this.owner.at, usable.door.step) > AT_STEP) {
            this.walkToUse(usable);
            return;
        }
        this.useHere(usable);
    }

    private useHere(usable: Usable): void {
        this.forget();
        this.current = usable;
        const { owner } = this;
        const at = this.spotOf(usable);
        if (distance(at, owner.at) > 0.05) turnTo(owner, at);
        if (usable.kind === 'door') {
            this.busy = true;
            if (usable.door.open) this.events.enter(usable.door);
            else this.events.say(closedDoorWords(usable.door));
            return;
        }
        this.busy = true;
        if (usable.kind === 'thing') {
            const { use } = usable;
            const times = (this.used.get(use.key) ?? 0) + 1;
            this.used.set(use.key, times);
            if (use.effect) this.events.effect(use.effect, at);
            if (use.gives === 'rose') this.rose = true;
            this.events.say({ name: use.name, line: times > 1 && use.againLine ? use.againLine.replace('{n}', String(times)) : use.line, more: null });
            return;
        }
        usable.who.path = [];
        usable.who.held = true;
        turnTo(usable.who, owner.at);
        if (usable.kind === 'character') {
            this.events.say({ name: usable.who.name, line: `${usable.called} answers in the Chat, where the story is told.`, more: null, inChat: true });
            return;
        }
        const { who } = usable;
        const rose = this.rose;
        this.rose = false;
        if (rose) this.events.effect('hearts', at);
        this.events.say({ name: who.person.name, line: rose ? this.data.townspeople.roseLine : who.person.line, more: null });
    }

    /** The talk box has closed. */
    listenAgain(): void {
        this.busy = false;
        for (const who of [...this.people, ...this.characters]) {
            if (who.held) who.wait = Math.max(who.wait, 3);
            who.held = false;
        }
        this.look();
    }

    /** A short tap on the pad: one tile, however quickly the finger left. */
    tapPush(push: Push): void {
        if (this.busy) return;
        this.forget();
        this.tap = { push, left: 1 };
        this.jumpIn = 0;
    }

    private jump(push: Push): void {
        const { owner } = this;
        turn(owner, faceOf(push.cols, push.rows) ?? owner.face);
        // One tile; half of one where the ground ends sooner.
        for (const far of [1, 0.5]) {
            const to = { col: owner.at.col + push.cols * far, row: owner.at.row + push.rows * far };
            if (!this.ground.clear(owner.at, to)) continue;
            owner.at = to;
            break;
        }
        this.look();
        this.events.stopped();
    }

    private push(push: Push, seconds: number): void {
        const { owner, ground } = this;
        const length = Math.hypot(push.cols, push.rows);
        const far = Math.min(owner.speed * seconds, this.tap ? this.tap.left * length : Infinity);
        const cols = (push.cols / length) * far;
        const rows = (push.rows / length) * far;
        turn(owner, faceOf(push.cols, push.rows, owner.face) ?? owner.face);
        owner.walked += seconds;
        const { col, row } = owner.at;
        // Along a wall when the way itself is closed.
        const ways = [{ col: col + cols, row: row + rows }, { col: col + cols, row }, { col, row: row + rows }];
        const to = ways.find((way) => distance(way, owner.at) > 1e-6 && ground.isGround(way));
        owner.moving = to !== undefined;
        if (to) owner.at = to;
        if (this.tap) {
            this.tap.left -= far / length;
            if (!to || this.tap.left < 1e-4) this.tap = null;
        }
    }

    // ---- a frame ------------------------------------------------------------------------------------------------

    step(seconds: number, held: Push | null): void {
        this.walk(seconds, held);
        this.stepped ||= distance(this.owner.at, this.opened) > 0.05;
    }

    private walk(seconds: number, held: Push | null): void {
        const { owner } = this;
        const wasMoving = owner.moving;
        const push = this.busy ? null : (this.tap?.push ?? held);
        if (push && (push.cols !== 0 || push.rows !== 0)) {
            if (owner.path.length > 0 || this.goal) {
                const { tap } = this;
                this.forget();
                this.tap = tap;
            }
            if (this.reduced) {
                owner.moving = false;
                this.jumpIn -= seconds;
                if (this.jumpIn <= 0) {
                    this.tap = null;
                    this.jump(push);
                    this.jumpIn = JUMP_SECONDS;
                }
            } else this.push(push, seconds);
        } else {
            this.jumpIn = 0;
            const arriving = owner.path.length > 0;
            advance(owner, seconds);
            if (arriving && owner.path.length === 0) {
                owner.moving = false;
                this.arrive();
                this.others(seconds);
                return;
            }
        }
        this.others(seconds);
        this.look();
        if (wasMoving && !owner.moving) this.events.stopped();
    }

    private others(seconds: number): void {
        const { owner } = this;
        if (this.reduced) {
            for (const who of [...this.people, ...this.characters]) who.moving = false;
            return;
        }
        this.day.step(seconds);
        for (const who of this.characters) {
            if (who.held) {
                who.moving = false;
                continue;
            }
            const far = distance(who.at, owner.at);
            if (who.path.length > 0) {
                // Making room, they go on round an owner who stands there.
                if (who.aside && !owner.moving) advance(who, seconds);
                // Stops short of the owner; a step away from them is always free.
                else if (far < ROOM_TO_STAND + who.speed * seconds && distance(who.path[0], owner.at) < far) {
                    who.path = [];
                    who.moving = false;
                    who.wait = 1.2;
                } else if (this.day.inTheWay(who)) {
                    who.path = [];
                    who.moving = false;
                } else advance(who, seconds);
                continue;
            }
            who.moving = who.aside = false;
            who.wait -= seconds;
            // Whose saved spot is behind somebody else's counter may walk out of there.
            const ground = who.behind ?? (who.home || !this.shared.isGround(who.at) ? this.ground : this.shared);
            who.covered = !owner.moving && covers(who.at, owner.at) ? who.covered + seconds : 0;
            if (!owner.moving && (far < ON_TOP || who.covered >= MAKE_ROOM)) {
                who.covered = 0;
                const passes = (spot: Spot) => fromLine(owner.at, who.at, spot) < far - 0.02 || !ground.clear(who.at, spot);
                // Only an owner who stands on them moves somebody away from a spot of their own.
                const mayGo = (spot: Spot) => !who.home || far < ON_TOP || distance(spot, who.home) <= HOME;
                const aside = (who.behind ?? (who.home ? this.ground : this.inSight)).best((spot) => (mayGo(spot) && distance(spot, owner.at) >= 1.3 && apart(spot, owner.at) && this.roomBeside(spot, who) ? distance(spot, who.at) + (passes(spot) ? 4 : 0) : Infinity));
                if (aside) who.path = ground.routeAround(who.at, aside, [owner.at], 0.95) ?? ground.route(who.at, aside);
                who.aside = who.path.length > 0;
                who.wait = 1.5;
            } else if (who.wait <= 0) {
                const to = this.random() < 0.4 ? null : this.somewhere(who.behind ?? (who.home ? this.ground : this.inSight), (spot) => (who.home ? distance(spot, who.home) <= HOME && ground.clear(who.home, spot) : distance(spot, who.at) <= 3 && ground.clear(who.at, spot)) && this.roomBeside(spot, who) && this.day.isFree(who, spot));
                who.path = to && apart(to, owner.at) ? ground.route(who.at, to) : [];
                who.wait = 2 + this.random() * 3;
            }
        }
    }

    /** Decides what has the label. */
    private look(): void {
        if (this.busy) return;
        const inReach: InReach<Usable>[] = [];
        for (const target of [...this.doors, ...this.things, ...this.outside, ...this.across]) {
            // From the counter, wherever behind it they are just now.
            const far = distance(target.kind === 'character' ? target.home : this.spotOf(target), this.owner.at) / target.reach;
            if (far < 1) inReach.push({ target, far, person: target.kind === 'person', walking: target.kind === 'person' && target.who.moving });
        }
        this.current = labelled(this.current, inReach);
    }
}

import { apart, covers, Day, isOutside, isSeated, MAKE_ROOM, Townsperson } from './painted-day';
import { ahead, closedDoorWords, distance, faceOf, fromLine, Ground, InReach, labelled, PaintedDoor, PaintedRoomData, PaintedPerson, PaintedRoomInChat, PaintedStanding, PaintedUse, Spot } from './painted-room';
import { Company, Guest, isBusy, withoutPosts } from './painted-seated';
import { firstWay } from './world-map';
import { shortNames } from './short-name';
import { advance, ON_TOP, OWNER_TURN_SPEED, ROOM_TO_STAND, settle, STROLL, stroll, turn, turnTo, Walker, walker } from './painted-walker';

// Everyone who walks in a painted Room and what the owner can use there (brief 2026-12-29-valcrest-painted-room-brief,
// sections 3 to 6): plain data and one `step` a frame, no React and no drawing. Where the townspeople go is painted-day.
// Coins, the rose and where townspeople went are gone with it: nothing here is saved or sent but the spots (`spots`).

/** Tiles a second. */
const OWNER_SPEED = 4.3;
const CHARACTER_SPEED = STROLL;
/** With no saved spot, a Character starts this near the owner. */
const FIRST_SPOT = 8;
/** Whoever stands on a spot of their own strolls this far from it. */
const HOME = 1;
/** A letter badge on such a spot is up where a face would be: a counter hides one that lies on the ground. In px of the drawing. */
const BADGE_UP = 34;
/** So many tiles' walk from it is theirs: all behind their counter, and not before it. Nobody else is put there or strolls there. */
const OWN_GROUND = 3.5;
/** Whoever is at a counter or desk of their own is talked to from this far from their spot; the owner gets within 3 tiles of it. */
const ACROSS = 4;
/** And has the label before all that lies there from this far to either side of the line they look along. */
const RIGHT_BEFORE = 1.25;
/** At a desk the owner can walk round, they have none from further to the side or from behind it. */
const BESIDE_DESK = 1.9;
/** After a talk they look back at the Room this many seconds later. */
const LOOKS_BACK = 1.5;
/** A label over a Character is this far above their feet, in px of the drawing. */
const OVER_HEAD = 78;
/** Whoever sits has the label from right beside them; from between two of them the table has it. */
const BESIDE_SEAT = 1.35;
/** And is walked to up to here. */
const NEAR_SEAT = 2;
/** Somebody whose way was cut short, as another stood in it, stands where nobody chose: they go on this soon. */
const GOES_ON = 0.4;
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
    /** The spot the Room keeps for them and the way they look there, while they stand there. */
    home: PaintedRoomData['start'] | null;
    /** The ground that is theirs alone, while they are behind a closed counter. */
    behind: Ground | null;
    /** The look of the picture of their own (lib/painted-people), if they have one: theirs from when it has come. */
    own: string | null;
    /** The circle with their letter, and how far above the ground it is: what they are without a picture, and until it is there. */
    badge: { look: string; lift: number };
    /** Seconds until they look at the Room from their own spot again, after a talk or a step beside it. */
    looksBack: number;
}

const wearsOwn = (who: CharacterWalker) => who.look === who.own;

const sameName = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

export type OpenDoor = PaintedDoor & { toPlaceId: number; open: boolean };

export type DoorWay = Extract<Usable, { kind: 'door' }>;

/** Something the owner can use; there is one object a door, a thing and a townsperson for as long as the Room is open. */
export type Usable =
    | { kind: 'door'; door: OpenDoor; reach: number; height: number }
    | { kind: 'thing'; use: PaintedUse; reach: number; height: number }
    | { kind: 'person'; who: Townsperson | Guest; reach: number; height: number }
    /** `desk` is their spot at a counter or desk of their own, which they are talked to across; anybody else is talked to beside them, wherever they are. */
    | { kind: 'character'; who: CharacterWalker; called: string; desk: PaintedRoomData['start'] | null; reach: number; height: number };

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

/** Nobody is talked to at a door, indoors, or on the way onto a seat. */
const isThere = (one: Usable) => one.kind === 'person' && (!('doing' in one.who) || isOutside(one.who) || isSeated(one.who));

export class Town {
    readonly ground: Ground;
    /** The ground without what is somebody's own: all there is for whoever has no such spot, but the owner. */
    private readonly shared: Ground;
    /** And without what a thing hides: where the Characters go in a Room that says where they stand. */
    private readonly inSight: Ground;
    readonly owner: Walker;
    readonly people: readonly Townsperson[];
    /** Who always sits at a table of the Room. */
    readonly guests: readonly Guest[];
    readonly characters: CharacterWalker[] = [];
    readonly company: Company;
    private readonly day: Day;
    readonly doors: DoorWay[];
    /** The Places a door towards the story leads to, the best first (lib/world-map). */
    towards: readonly number[] = [];
    readonly things: Usable[];
    private readonly persons: Usable[] = [];
    /** The names of every picture there is by now. */
    private readonly pictures: Set<string>;
    /** The Characters, to talk to: across a counter or desk of their own, or beside them. */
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
        private readonly start: { owner: Spot | null; from: number | null; characters: ReadonlyArray<{ id: number; name: string; at: Spot | null; look: string; own?: string | null }>; hidden?: (spot: Spot) => boolean; /** Where a pillar or a tall lamp is before somebody: nobody strolls there from a spot of their own. */ behindPost?: (spot: Spot) => boolean; /** The names of the Room's pictures: nobody is there without theirs. */ pictures?: ReadonlySet<string> },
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
        const pictures = (this.pictures = new Set(start.pictures));
        this.shared = withoutPosts(taken.length === 0 ? this.ground : this.ground.without((spot) => taken.some((one) => one.isGround(spot))), data.townspeople, pictures);
        this.inSight = standing.length > 0 && start.hidden ? this.shared.without(start.hidden) : this.shared;
        this.company = new Company(data, this.shared, pictures, random);
        this.guests = this.company.guests;
        this.day = new Day(this.shared, data.townspeople, inChat.timeOfDay, this.owner, this.characters, random, this.company, (look) => !start.pictures || pictures.has(`${look}_0`) || pictures.has(`${look}_walk_se_0`));
        this.people = this.day.people;
        this.meet([...this.people, ...this.guests]);
        const ownOf = (name: string) => owned.find((spot) => sameName(spot.for!, name));
        // Where the Room names good spots: whoever has a saved one, then whoever has one of their own, then the others.
        const turnOf = (one: { name: string; at: Spot | null }) => (standing.length === 0 || one.at ? 0 : ownOf(one.name) ? 1 : 2);
        const good = standing.filter((spot) => spot.for === undefined && !start.behindPost?.(spot));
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
            const home = own && grounds.get(own)!.isGround(at) ? { col: own.col, row: own.row, face: own.face } : null;
            // The way the Room says, also when it is their saved spot by now.
            const face = home ? own!.face : (standing.find((spot) => distance(spot, at) < 0.01)?.face ?? 'se');
            const lift = home && one.look.startsWith('letter-') ? BADGE_UP : 0;
            this.characters.push({ ...walker(one.look, at, CHARACTER_SPEED, face), wait: 2 + this.random() * 3, id: one.id, name: one.name, covered: 0, aside: false, home, behind: home && behind, lift, own: one.own ?? null, badge: { look: one.look, lift }, looksBack: 0 });
        }
        for (const { home, behind, at } of this.characters) if (home && !behind) this.day.makeWayFor(at);
        const order = start.characters.map((one) => one.id);
        this.characters.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        const called = shortNames(start.characters);
        this.across = this.characters.map((who) => {
            const desk = who.home && (who.behind || this.deskBefore(who.home) >= 0) ? who.home : null;
            return { kind: 'character', who, called: called.get(who.id) ?? who.name, desk, reach: desk ? ACROSS : data.townspeople.reach, height: OVER_HEAD };
        });
        this.settleAll(Infinity);
    }

    /** Whoever has words can be talked to. */
    private meet(some: ReadonlyArray<Townsperson | Guest>): void {
        const { reach, labelHeight } = this.data.townspeople;
        this.persons.push(...some.filter((who) => who.person).map((who): Usable => ({ kind: 'person', who, reach, height: labelHeight })));
    }

    /** Somebody's own picture has come (lib/painted-people): from now on they are in the Room, a Character as themselves. */
    join(names: Iterable<string>): void {
        for (const name of names) this.pictures.add(name);
        for (const who of this.characters) if (who.own && this.pictures.has(`${who.own}_stand_se`)) Object.assign(who, { look: who.own, lift: 0 });
        const came = [...this.company.join(), ...this.day.join()];
        this.meet(came);
        for (const who of came) settle(who, Infinity);
    }

    /** Whether whoever stands on a spot is clear of every other Character, of where the townspeople are and will stand, and of who always sits or stands at their place. */
    private roomBeside(spot: Spot, who?: Walker): boolean {
        return this.characters.every((other) => other === who || apart(other.path.at(-1) ?? other.at, spot)) && this.people.every((other) => !isOutside(other) || (apart(other.place, spot) && apart(other.at, spot))) && this.guests.every((other) => !covers(other.at, spot));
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

    /** The way to a spot round everybody who stands. */
    private around(who: CharacterWalker, to: Spot, ground: Ground): Spot[] | null {
        return ground.routeAround(who.at, to, [this.owner, ...this.standers].flatMap((one) => (one === who ? [] : [one.at])), ROOM_TO_STAND * 0.95);
    }

    /** Somebody has stopped in a Character's way: round them to where they were going, when that is free still. */
    private goRound(who: CharacterWalker): boolean {
        const to = who.path.at(-1)!;
        const way = this.roomBeside(to, who) ? this.around(who, to, who.behind ?? (who.home || !this.shared.isGround(who.at) ? this.ground : this.shared)) : null;
        if (!way?.length) return false;
        who.path = way;
        return !this.day.inTheWay(who);
    }

    private somewhere(ground: Ground, allowed: (spot: Spot) => boolean): Spot | null {
        return ground.best((spot) => (allowed(spot) ? this.random() : Infinity));
    }

    /** Whoever is out of doors, the owner first. */
    get everyone(): Walker[] {
        return [this.owner, ...this.people.filter((one) => one.shown > 0), ...this.guests, ...this.characters];
    }

    /** Who stands on the ground now, but the owner: who sits is in nobody's way. */
    private get standers(): Walker[] {
        return this.everyone.filter((one) => one !== this.owner && !one.moving && one.on === null);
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

    /** Whether the owner is at another open door than the one named at first look: that one has its own label, and a far one only confuses. */
    get atAnotherDoor(): boolean {
        const { wayOut } = this;
        return this.doors.some((one) => one !== wayOut && one.door.open && distance(this.spotOf(one), this.owner.at) < one.reach);
    }

    /** The owner's way to a door's step, from where they stand. */
    wayTo({ step }: OpenDoor): Spot[] {
        return [this.owner.at, ...this.ground.route(this.owner.at, step)];
    }

    label(usable: Usable): string {
        if (usable.kind === 'door') return usable.door.open ? usable.door.label : `${usable.door.place} (closed)`;
        if (usable.kind === 'thing') return usable.use.label;
        if (usable.kind === 'character') return `Talk to ${usable.called}`;
        return `${this.rose ? 'Give the rose to' : 'Talk to'} ${usable.who.person!.called}`;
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
        return this.persons.filter(isThere);
    }

    /** What somebody is to the owner. */
    usableOf(who: Walker): Usable | undefined {
        const talks = [...this.outside, ...this.across].find((one) => (one.kind === 'person' || one.kind === 'character') && one.who === who);
        // One of a company who has no words of their own: the owner listens to the table.
        const table = talks ? undefined : who.stay?.seat?.table.use;
        return talks ?? (table === undefined ? undefined : this.things.find((one) => one.kind === 'thing' && one.use.key === table));
    }

    /** The nearest townsperson with that name; undefined while they are all indoors. */
    personNamed(name: string): Usable | undefined {
        const far = (one: Usable) => distance(this.spotOf(one), this.owner.at);
        return this.outside.filter((one) => one.kind === 'person' && one.who.person!.name === name).sort((a, b) => far(a) - far(b))[0];
    }

    // ---- what the owner does ------------------------------------------------------------------------------------

    private forget(): void {
        if (this.goal?.kind === 'person' || this.goal?.kind === 'character') this.goal.who.held = false;
        this.goal = null;
        this.owner.path = [];
        this.tap = null;
    }

    /** Walks to the nearest spot to `to` that somebody can stand on. Returns that spot. */
    walkTo(to: Spot): Spot | null {
        if (this.busy) return null;
        this.forget();
        const taken = this.standers;
        const spot = this.ground.nearest(to, (one) => taken.every((other) => distance(other.at, one) >= ON_TOP));
        if (spot) this.go(spot);
        return spot;
    }

    /** Walks to a door's step, or to a thing or somebody, and uses it. Returns where to. */
    walkToUse(usable: Usable): Spot | null {
        if (this.busy) return null;
        this.forget();
        const { owner } = this;
        this.goal = usable;
        if (usable.kind === 'door') {
            this.go(this.ground.nearest(usable.door.step) ?? usable.door.step);
            return usable.door.step;
        }
        if (usable.kind === 'character' && usable.desk) {
            // To the counter, right before them.
            const { desk } = usable;
            const taken = this.standers;
            const before = this.ground.nearest(this.frontOf(desk), (one) => distance(one, desk) < usable.reach && taken.every((other) => distance(other.at, one) >= ROOM_TO_STAND));
            if (before) this.go(before);
            else this.goal = null;
            return before && usable.who.at;
        }
        const target = this.spotOf(usable);
        const who = usable.kind === 'thing' ? null : usable.who;
        if (who) {
            who.held = true;
            who.path = [];
        }
        const least = who ? ROOM_TO_STAND : 0;
        const from = distance(target, owner.at);
        const near = (far: number) => far >= least && far <= this.nearTo(usable);
        // Straight before or behind somebody, one of the two covers the other: beside them, if there is room.
        const covered = (one: Spot) => who !== null && Math.abs(one.col - one.row - (target.col - target.row)) < 1.4;
        if (near(from) && !covered(owner.at) && this.ground.isGround(owner.at)) {
            this.arrive();
            return target;
        }
        // On the near side of it; with a Character, where both are seen: not over somebody else, and not behind a thing.
        const others = usable.kind === 'character' ? this.standers.filter((one) => one !== who) : [];
        const unseen = (one: Spot) => (others.some((other) => distance(other.at, one) < ROOM_TO_STAND) ? 20 : 0) + (usable.kind === 'character' && this.start.hidden?.(one) ? 5 : 0);
        const spot = this.ground.best((one) => (near(distance(one, target)) ? distance(one, owner.at) + (covered(one) ? 10 : 0) + unseen(one) : Infinity));
        if (spot) this.go(spot);
        return spot ? target : null;
    }

    /** The way somebody looks from a spot of their own, by quarter tiles; and where on it their counter or desk begins, -1 with open ground before them. */
    private lineBefore(home: PaintedRoomData['start']): Spot[] {
        return Array.from({ length: Math.floor(ACROSS / 0.25) }, (_, i) => ahead(home, home.face, (i + 1) * 0.25));
    }

    private deskBefore(home: PaintedRoomData['start']): number {
        return this.lineBefore(home).findIndex((spot) => !this.ground.isGround(spot));
    }

    /** The ground before somebody's counter or desk, the way they look. */
    private frontOf(home: PaintedRoomData['start']): Spot {
        const [line, desk] = [this.lineBefore(home), this.deskBefore(home)];
        // Without anything between them, a step away.
        return (desk < 0 ? undefined : line.slice(desk).find((spot) => this.ground.isGround(spot))) ?? line[4];
    }

    /** Whether the owner stands right before somebody at their counter or desk. */
    private isBefore(home: PaintedRoomData['start']): boolean {
        const [way, { col, row }] = [ahead({ col: 0, row: 0 }, home.face, 1), this.owner.at];
        const [cols, rows] = [col - home.col, row - home.row];
        return cols * way.col + rows * way.row > 0 && Math.abs(cols * way.row - rows * way.col) <= RIGHT_BEFORE;
    }

    /** How near to a thing or somebody the owner goes to use it. */
    private nearTo(usable: Usable): number {
        if (usable.kind !== 'person' || !usable.who.stay?.seat) return usable.reach * 0.92;
        return usable.who.on !== null ? NEAR_SEAT : this.ground.isGround(usable.who.at) ? usable.reach : ACROSS;
    }

    /** Everybody who is ever in this Room, for the list: nobody whose pictures are missing. */
    get folk(): PaintedPerson[] {
        const here = new Set(this.persons.flatMap((one) => (one.kind === 'person' ? [one.who.person!.key] : [])));
        return this.data.townspeople.people.filter((one) => here.has(one.key));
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
        const standing = this.standers.map((one) => one.at);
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
        // Whoever has a place of their own has pictures for one way only.
        if (!usable.who.stay?.seat) turnTo(usable.who, owner.at);
        if (usable.kind === 'character') {
            this.events.say({ name: usable.who.name, line: `${usable.called} answers in the Chat, where the story is told.`, more: null, inChat: true });
            return;
        }
        const { who } = usable;
        const rose = this.rose;
        this.rose = false;
        if (rose) this.events.effect('hearts', at);
        this.events.say({ name: who.person!.name, line: rose ? this.data.townspeople.roseLine : who.person!.line, more: null });
    }

    /** The talk box has closed. */
    listenAgain(): void {
        this.busy = false;
        for (const who of [...this.people, ...this.guests, ...this.characters]) {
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
                const { col, row } = owner.at;
        // Along a wall when the way itself is closed.
        const ways = [{ col: col + cols, row: row + rows }, { col: col + cols, row }, { col, row: row + rows }];
        const to = ways.find((way) => distance(way, owner.at) > 1e-6 && ground.isGround(way));
        owner.moving = to !== undefined;
        if (to) {
            owner.walked += distance(to, owner.at);
            owner.at = to;
        }
        if (this.tap) {
            this.tap.left -= far / length;
            if (!to || this.tap.left < 1e-4) this.tap = null;
        }
    }

    // ---- a frame ------------------------------------------------------------------------------------------------

    private settleAll(seconds: number): void {
        settle(this.owner, seconds, OWNER_TURN_SPEED);
        for (const some of [this.people, this.guests, this.characters]) for (const who of some) settle(who, seconds);
    }

    step(seconds: number, held: Push | null): void {
        this.walk(seconds, held);
        // With reduced motion nobody is seen turning.
        this.settleAll(this.reduced ? Infinity : seconds);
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
                who.looksBack = LOOKS_BACK;
                continue;
            }
            const far = distance(who.at, owner.at);
            // On their feet they breathe, shift their weight and look about, as the townspeople do at a stop.
            if (wearsOwn(who) && who.path.length === 0 && !who.stay) this.company.stop(who);
            if (who.path.length > 0) {
                // Making room, they go on round an owner who stands there.
                if (who.aside && !owner.moving) stroll(who, seconds);
                // Stops short of the owner; a step away from them is always free.
                else if (far < ROOM_TO_STAND + who.speed * seconds && distance(who.path[0], owner.at) < far) {
                    who.path = [];
                    who.moving = false;
                    who.wait = 1.2;
                } else if (this.day.inTheWay(who) && !this.goRound(who)) {
                    who.path = [];
                    who.moving = false;
                    who.wait = GOES_ON;
                } else stroll(who, seconds);
                continue;
            }
            who.moving = who.aside = false;
            who.wait -= seconds;
            // Nobody drawn stands with their back to whoever comes to their counter.
            if (wearsOwn(who) && who.home && who.face !== who.home.face && (who.looksBack -= seconds) <= 0) turn(who, who.home.face);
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
            } else if (who.wait <= 0 && !isBusy(who.stay)) {
                const crowded = !who.home && (!this.roomBeside(who.at, who) || !this.inSight.isGround(who.at));
                const to = crowded || this.random() < 0.4 ? null : this.somewhere(who.behind ?? (who.home ? this.ground : this.inSight), (spot) => (who.home ? distance(spot, who.home) <= HOME && ground.clear(who.home, spot) && !this.start.behindPost?.(spot) : distance(spot, who.at) <= 3 && ground.clear(who.at, spot)) && this.roomBeside(spot, who) && this.day.isFree(who, spot));
                who.path = to && apart(to, owner.at) ? ground.route(who.at, to) : [];
                // Over somebody, under them, or behind a thing: no rest there, but to the nearest spot where they are clear of everybody, round whoever stands.
                const clear = crowded ? this.inSight.best((spot) => (apart(spot, owner.at) && this.roomBeside(spot, who) ? distance(spot, who.at) : Infinity)) : null;
                if (clear) who.path = this.around(who, clear, ground) ?? ground.route(who.at, clear);
                who.wait = 2 + this.random() * 3;
            }
            if (who.path.length === 0) continue;
            who.looksBack = 0;
            who.ends = wearsOwn(who) && who.home ? who.home.face : null;
            if (who.stay) this.company.leave(who);
        }
    }

    /** Decides what has the label. */
    private look(): void {
        if (this.busy) return;
        const inReach: InReach<Usable>[] = [];
        for (const some of [this.doors, this.things, this.persons, this.across]) for (const target of some) {
            // Most are far off: that is the first question, sixty times a second.
            if (target.kind === 'person' && (Math.abs(target.who.at.col - this.owner.at.col) > ACROSS || Math.abs(target.who.at.row - this.owner.at.row) > ACROSS || !isThere(target))) continue;
            // From the counter, wherever behind it they are just now.
            const desk = target.kind === 'character' ? target.desk : null;
            const before = desk !== null && distance(desk, this.owner.at) < ACROSS && this.isBefore(desk);
            const reach = target.kind === 'person' && target.who.on !== null ? BESIDE_SEAT : target.kind === 'person' && !this.ground.isGround(target.who.at) ? ACROSS : desk && target.kind === 'character' && !before && !target.who.behind ? BESIDE_DESK : target.reach;
            const far = distance(desk ?? this.spotOf(target), this.owner.at) / reach;
            // Whoever is nowhere in particular is as a townsperson.
            const person = target.kind === 'person' || (target.kind === 'character' && !desk);
            if (far < 1) inReach.push({ target, far, person, walking: person && target.who.moving, before });
        }
        this.current = labelled(this.current, inReach);
    }
}

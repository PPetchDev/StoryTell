import { bear, Body, body } from './painted-body';
import { Bearing, CARDS, FIRST, FIRST_STANDING, GESTURE, JOIN, LAUGH, LIVELINESS, MUSIC, PAUSE_MUSIC, PICTURE, Range, REACH, REST_STANDING, rhythmOf, Rhythm, TALK, TOAST, Way, WAYS, WORK } from './painted-lively';
import { ahead, Face, Ground, opposite, PaintedPerson, PaintedRoomData, PaintedSeat, PaintedTable, PlacedThing, Spot, toPoint } from './painted-room';
import { Walker, walker } from './painted-walker';

// Whoever stays at a place of a painted Room (town-kit/indoors/SEATED.md): at a table, at a post of their own such as behind
// a closed counter, or for a while at a stop of their round. They rest, and now and then do something they have pictures of,
// each in their own time and with those beside them. Plain data and one `step` a frame.

/** What anybody does who only stands for a while; anything else waits for a step of their round that asks for it. */
const IN_PASSING: ReadonlySet<string> = new Set(['drink', 'laugh', 'turn']);
/** Without an act somebody who stands looks beside them now and then: another of their pictures, so everybody has it. */
const BESIDE: Record<Face, readonly Face[]> = { n: ['ne', 'nw'], ne: ['n'], nw: ['n'], s: ['se', 'sw'], se: ['s'], sw: ['s'], e: ['ne', 'se'], w: ['nw', 'sw'] };
const GLANCE = '>';
const GLANCES: Range = [0.9, 2.4];
/** Whoever a step of their round asks for an act begins it so long after they stopped. */
const ASKED = 0.5;
/** What a table has for somebody is let go when they could not begin it for so long; and they begin nothing long this soon before it. */
const LET_GO = 1.2;
const SOON_DUE = 2.4;

/** From where somebody sits down: so far behind the seat, away from the table; and no further from that than half of it. */
const BEHIND_SEAT = 1.1;
/** Nobody else walks nearer than this to somebody at a post, or to the round of a couple who dance. */
const ROOM_AT_POST = 0.9;
/** Dancers begin and end their round this softly, in seconds. */
const EASE = 0.9;
/** A sitting person's picture round their seat, in px of the drawing. */
const SITS = { half: 24, up: 84, down: 14 };
export const SITTING_WIDTH = SITS.half * 2;

export interface Seat extends PaintedSeat {
    table: PaintedTable;
    /** The ground behind it; null where nobody gets to it. */
    from: Spot | null;
    /** Who is here, or on the way to it: one at a time. */
    by: Walker | null;
}

/** A picture for so many seconds, and how they hold themselves meanwhile. */
type Frame = [pose: string, seconds: number, body?: Partial<Bearing>];

/** What the table or their round has for somebody, in so many seconds. */
interface Cue {
    act: string;
    in: number;
    /** From the moment they begin; else as anybody does that act. */
    frames?: () => Frame[];
    asked?: boolean;
}

export interface Stay {
    /** Null at a stop of a round. */
    seat: Seat | null;
    act: string | null;
    /** What is still to be shown of it. */
    frames: Frame[];
    last: string | null;
    /** Seconds of rest left. */
    wait: number;
    cue: Cue | null;
    /** How their one painting leans, nods and shakes. */
    body: Body;
    /** Dancers: how far round they are, and how much of their speed they have. */
    round: number;
    pace: number;
}

type Together = keyof Rhythm['together'];
/** A table, and what those at it do together now. */
interface Party {
    table: PaintedTable;
    seats: readonly Seat[];
    /** Seconds until they begin something, or until it goes on. */
    next: number;
    /** How long nobody has done anything. */
    still: number;
    doing: { what: Together; left: number; one: Walker; other: Walker } | null;
}

/** Somebody who is always at their table or post. */
export interface Guest extends Walker {
    /** What they say; one without words is part of the table's talk. */
    person: PaintedPerson | null;
    stay: Stay & { seat: Seat };
}

const MIRRORED: Partial<Record<Face, Face>> = { se: 'sw', sw: 'se', ne: 'nw', nw: 'ne' };

/** Somebody's picture on a seat or on their feet, drawn that way or the other way round; null without one. */
export function posePicture(look: string, face: Face, pose: string, sits: boolean, has: (name: string) => boolean): { name: string; mirrored: boolean } | null {
    const [act, n = '0'] = pose.split('_');
    const [own, other] = [face, MIRRORED[face]].map((way) => (sits ? `${look}_sit_${way}_${pose}` : `${look}_${act}_${way}_${n}`));
    return has(own) ? { name: own, mirrored: false } : has(other) ? { name: other, mirrored: true } : null;
}

const wayOf = (act: string, pictures: number): Way => WAYS[act] ?? (pictures > 2 ? GESTURE : WORK);
const isMusic = (act: string | null) => act !== null && WAYS[act]?.goes === 'music';
/** What the app does with the picture at rest, or with one look beside them. */
const SMALL: ReadonlySet<string> = new Set(['nod', 'look', 'lean', 'shift']);
const isSmall = (act: string | null) => act !== null && SMALL.has(act);
/** Whether somebody is in the middle of something, and leaves when it is done. */
export const isBusy = (stay: Stay | null) => stay !== null && stay.act !== null && stay.act !== 'doze';

/** What they show now: a picture of an act, or `rest`. */
export const poseOf = (stay: Stay, turns: boolean): string => (turns ? 'turn_0' : (stay.frames[0]?.[0] ?? 'rest'));
/** The way they look while they only look beside them. */
export const glanceOf = (pose: string): Face | null => (pose.startsWith(GLANCE) ? (pose.slice(1) as Face) : null);

/** What everybody can do, by the names of the pictures. */
class Acts {
    private readonly known = new Map<string, ReadonlyMap<string, number>>();

    constructor(private readonly pictures: ReadonlySet<string>) {}

    /** Each act somebody has pictures of that way, and how many. */
    of(look: string, face: Face, sits: boolean): ReadonlyMap<string, number> {
        const key = `${look} ${face} ${sits}`;
        const before = this.known.get(key);
        if (before) return before;
        const has = (name: string) => this.pictures.has(name);
        const out = new Map<string, number>();
        for (const name of this.pictures) {
            if (!name.startsWith(`${look}_`)) continue;
            const parts = name.slice(look.length + 1).split('_');
            if (parts.length !== (sits ? 4 : 3) || parts.at(-1) !== '0' || (sits && parts[0] !== 'sit')) continue;
            const act = sits ? parts[2] : parts[0];
            if (['walk', 'stand', 'rest', 'sit'].includes(act)) continue;
            let count = 0;
            while (posePicture(look, face, `${act}_${count}`, sits, has)) count++;
            if (count > 0) out.set(act, count);
        }
        this.known.set(key, out);
        return out;
    }

    /** There are more pictures now. */
    forget(): void {
        this.known.clear();
    }

    /** Nobody is there only to be looked at: they have a picture at rest, and something they do besides dozing. */
    lives(look: string, { face, on }: PaintedSeat): boolean {
        const sits = on !== undefined;
        return posePicture(look, face, 'rest', sits, (name) => this.pictures.has(name)) !== null && [...this.of(look, face, sits).keys()].some((act) => act !== 'doze');
    }
}

/** The ground without the places of those who stand at a post, and the round of those who dance; also of who is still to come. */
export function withoutPosts(ground: Ground, { tables = [], sheets = {} }: PaintedRoomData['townspeople'], pictures: ReadonlySet<string>): Ground {
    const acts = new Acts(pictures);
    const posts = tables.flatMap(({ seats }) => seats.filter((seat) => seat.on === undefined && seat.who !== undefined && ((seat.look ?? seat.who) in sheets || acts.lives(seat.look ?? seat.who, seat))));
    if (posts.length === 0) return ground;
    return ground.without((spot) => posts.some((post) => Math.hypot(spot.col - post.col, spot.row - post.row) < ROOM_AT_POST + (post.circle?.tiles ?? 0)));
}

export class Company {
    readonly seats: readonly Seat[];
    readonly guests: Guest[] = [];
    private readonly acts: Acts;
    private readonly staying = new Set<Walker>();
    private readonly parties: readonly Party[];
    /** Until when each company makes music, in seconds of `now`. */
    private readonly music = new Map<PaintedTable, number>();
    /** And until when it rests before the next piece. */
    private readonly silence = new Map<PaintedTable, number>();
    private now = 0;
    /** For how they hold themselves, which every frame asks for: the rest of the Room's chance does not hang on that. */
    private seed = 1;
    private readonly own = () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;

    constructor(
        private readonly room: Pick<PaintedRoomData, 'townspeople'>,
        ground: Ground,
        /** May get more names later: `join`. */
        pictures: ReadonlySet<string>,
        private readonly random: () => number,
    ) {
        const { tables = [] } = room.townspeople;
        this.acts = new Acts(pictures);
        this.seats = tables.flatMap((table) =>
            table.seats.map((seat) => {
                const behind = ahead(seat, opposite(seat.face), BEHIND_SEAT);
                const from = ground.nearest(behind);
                return { ...seat, table, by: null, from: from && Math.hypot(from.col - behind.col, from.row - behind.row) <= BEHIND_SEAT / 2 ? from : null };
            }),
        );
        this.fill();
        this.parties = tables.map((table) => ({ table, seats: this.seats.filter((seat) => seat.table === table), next: this.some(FIRST), still: 0, doing: null }));
    }

    /** Whoever is always on a seat or at a post and has their pictures by now. */
    private fill(): Guest[] {
        const came = this.seats.flatMap((seat) => {
            if (seat.who === undefined || seat.by || !this.acts.lives(seat.look ?? seat.who, seat)) return [];
            const who = Object.assign(walker(seat.look ?? seat.who, seat, 0, seat.face), { person: this.room.townspeople.people.find((one) => one.key === seat.who) ?? null });
            this.take(who, seat);
            return [who as Guest];
        });
        this.guests.push(...came);
        return came;
    }

    /** More pictures have come. Returns who is here now because of them. */
    join(): Guest[] {
        this.acts.forget();
        return this.fill();
    }

    /** A seat at that table for somebody who walks there, by chance; null when none is left for them. */
    freeSeat(table: string, look: string, clear: (from: Spot) => boolean): (Seat & { from: Spot }) | null {
        const free = this.seats.filter((seat): seat is Seat & { from: Spot } => seat.table.key === table && seat.who === undefined && seat.on !== undefined && !seat.by && seat.from !== null && this.acts.lives(look, seat) && clear(seat.from));
        return free.length === 0 ? null : free[Math.floor(this.random() * free.length)];
    }

    private begin(who: Walker, seat: Seat | null): void {
        who.stay = { seat, act: null, frames: [], last: null, wait: this.some(seat ? FIRST : FIRST_STANDING), cue: null, body: body(), round: 0, pace: 0 };
        this.staying.add(who);
    }

    /** Somebody sits down, or is at their post from now on. */
    take(who: Walker, seat: Seat): void {
        seat.by = who;
        who.at = { col: seat.col + (seat.circle?.tiles ?? 0), row: seat.row };
        who.face = seat.face;
        who.moving = false;
        who.on = seat.on ?? null;
        this.begin(who, seat);
    }

    /** Somebody has come to a stop of their round, which may ask for an act. */
    stop(who: Walker, act?: string): void {
        this.begin(who, null);
        if (act !== undefined && this.acts.of(who.look, who.face, false).has(act)) who.stay!.cue = { act, in: ASKED, asked: true };
    }

    leave(who: Walker): void {
        who.stay = who.on = null;
        this.staying.delete(who);
    }

    /** With reduced motion everybody is at rest. */
    rest(): void {
        for (const { stay } of this.staying) if (stay) Object.assign(stay, { act: null, frames: [], cue: null, body: body(), pace: 0 });
        for (const party of this.parties) party.doing = null;
        this.music.clear();
    }

    /** Whether somebody the owner talks with has a picture for it. */
    turns(who: Walker): boolean {
        return who.held && who.stay?.seat != null && this.acts.of(who.look, who.face, who.on !== null).has('turn');
    }

    private some([from, to]: Range): number {
        return from + this.random() * (to - from);
    }

    /** The most of a table do so for themselves, somebody always does something, and now and then they do it together. */
    step(seconds: number, late: boolean): void {
        this.now += seconds;
        const rhythm = rhythmOf(late);
        for (const who of this.staying) {
            const stay = who.stay!;
            this.circle(who, stay, seconds);
            this.act(who, stay, seconds, late, rhythm);
            bear(stay.body, who.held ? {} : (stay.frames[0]?.[2] ?? {}), seconds, this.own);
        }
        for (const party of this.parties) this.gather(party, seconds, late, rhythm);
    }

    private act(who: Walker, stay: Stay, seconds: number, late: boolean, rhythm: Rhythm): void {
        if (who.held) {
            Object.assign(stay, { act: null, frames: [], cue: null, wait: Math.max(stay.wait, 1.5) });
            return;
        }
        if (stay.cue) {
            stay.cue.in -= seconds;
            if (!stay.cue.asked && stay.cue.in < -LET_GO) stay.cue = null;
        }
        const left = stay.seat ? (this.music.get(stay.seat.table) ?? 0) - this.now : 0;
        const tune = left > JOIN && (!stay.act || isSmall(stay.act)) ? [...this.can(who).keys()].find(isMusic) : undefined;
        if (tune) return this.start(stay, tune, this.framesOf(tune, this.can(who).get(tune)!, left));
        // A nod or a look gives way to what the table has for them.
        if (stay.act && !(isSmall(stay.act) && stay.cue && stay.cue.in <= 0 && !isSmall(stay.cue.act))) {
            stay.frames[0][1] -= seconds;
            if (stay.frames[0][1] <= 0) stay.frames.shift();
            if (stay.frames.length === 0) {
                stay.last = stay.act;
                stay.act = null;
                stay.wait = stay.seat ? this.some(rhythm.rest) / LIVELINESS : this.some(REST_STANDING);
            }
            return;
        }
        stay.wait -= seconds;
        const { cue } = stay;
        if (cue && cue.in <= 0) {
            stay.cue = null;
            const pictures = this.can(who).get(cue.act);
            const frames = cue.frames?.() ?? (pictures ? this.framesOf(cue.act, pictures) : []);
            if (frames.length > 0) this.start(stay, cue.act, frames);
        } else if (stay.wait <= 0 && !(cue && (cue.asked || cue.in < SOON_DUE))) this.idle(who, stay, this.can(who), late, rhythm);
    }

    private can(who: Walker): ReadonlyMap<string, number> {
        return this.acts.of(who.look, who.face, who.on !== null);
    }

    private start(stay: Stay, act: string, frames: Frame[]): void {
        stay.act = act;
        stay.frames = frames;
    }

    private framesOf(act: string, pictures: number, music = 0): Frame[] {
        const { goes, stays, times = [1, 1], shows, between, body: held = {} } = wayOf(act, pictures);
        if (goes === 'music') {
            const [beat] = stays;
            let at = 0;
            // Now and then a picture stays for two beats, or the round is seen.
            return Array.from({ length: Math.max(1, Math.round(music / beat)) }, () => [`${act}_${this.random() < 0.12 && act === 'play' ? at : (at = (at + 1) % pictures)}`, beat]);
        }
        const often = Math.max(1, Math.round(this.some(times)));
        if (goes === 'held' && pictures <= 2) {
            const pose = `${act}_${shows === 'last' ? pictures - 1 : 0}`;
            return Array.from({ length: often }, (_, k): Frame[] => [...(k > 0 && between ? [['rest', this.some(between), { ...held, talk: (held.talk ?? 0) / 2 }] as Frame] : []), [pose, this.some(stays), held]]).flat();
        }
        // More than two pictures are a way to somewhere, whatever it is.
        if (goes === 'fro' && pictures <= 2) {
            return Array.from({ length: often }, () => Array.from({ length: pictures }, (_, k): Frame => [`${act}_${k}`, this.some(stays), held])).flat();
        }
        const each = Math.min(PICTURE[1], Math.max(PICTURE[0], REACH / pictures));
        const there = Array.from({ length: pictures - 1 }, (_, k): Frame => [`${act}_${k}`, each * this.some([0.9, 1.15])]);
        const once = (): Frame[] => [...there.map(([pose, seconds]): Frame => [pose, seconds, held]), [`${act}_${pictures - 1}`, this.some(goes === 'fro' ? [0.25, 0.7] : stays), held], ...there.map(([pose, seconds]): Frame => [pose, seconds]).reverse()];
        return Array.from({ length: goes === 'fro' ? Math.max(1, Math.round(often / 2)) : 1 }, once).flat();
    }

    /** What needs no picture of its own; a look only where there is one for it. */
    private small(who: Walker, act: string, late = false): Frame[] {
        const long = late ? 1.4 : 1;
        if (act === 'look' && this.can(who).has('turn')) return [['turn_0', this.some([0.6, 1.5]) * long, { lean: 0.15, side: this.some([-0.6, 0.6]) }]];
        if (act === 'lean') return [['rest', this.some([1, 2.2]) * long, { lean: this.some([0.75, 1.1]), nod: 0.2 }]];
        if (act === 'shift') return [['rest', this.some([0.9, 1.8]) * long, { side: this.random() < 0.5 ? -1.6 : 1.6, lean: -0.35 }]];
        const nod = (): Frame[] => [['rest', this.some([0.16, 0.24]) * long, { lean: 0.35, nod: 1 }], ['rest', this.some([0.16, 0.24]) * long, { lean: 0.3 }]];
        return [...nod(), ...(this.random() < 0.65 ? nod() : [])];
    }

    /** Their rest is over, and nobody has something for them. */
    private idle(who: Walker, stay: Stay, can: ReadonlyMap<string, number>, late: boolean, rhythm: Rhythm): void {
        const { seat } = stay;
        if (!seat) {
            const act = this.choose(stay, [...can].filter(([one]) => IN_PASSING.has(one)).map(([one, pictures]) => [one, wayOf(one, pictures).often[late ? 1 : 0]]));
            if (act) return this.start(stay, act, this.framesOf(act, can.get(act)!));
            const beside = BESIDE[who.face];
            return this.start(stay, 'glance', [[GLANCE + beside[Math.floor(this.random() * beside.length)], this.some(GLANCES)]]);
        }
        const table = this.parties.find((one) => one.table === seat.table)!.seats.flatMap(({ by }) => (by?.stay ? [by.stay] : []));
        const most = Math.max(1, Math.floor(table.length * rhythm.share));
        const full = table.filter(({ act }) => act !== null && act !== 'doze' && !isSmall(act) && !isMusic(act)).length >= most;
        const silent = (this.silence.get(seat.table) ?? 0) > this.now;
        const some = [
            ...[...can].filter(([act]) => (isMusic(act) ? !silent : !full || act === 'doze')).map(([act, pictures]): [string, number] => [act, wayOf(act, pictures).often[late ? 1 : 0]]),
            ...Object.entries(rhythm.small).filter(([act]) => act !== 'look' || can.has('turn')),
        ];
        const act = this.choose(stay, some)!;
        const pictures = can.get(act);
        if (pictures === undefined) return this.start(stay, act, this.small(who, act, late));
        const lasts = isMusic(act) ? this.some(MUSIC) : 0;
        if (lasts) {
            this.music.set(seat.table, this.now + lasts);
            this.silence.set(seat.table, this.now + lasts + this.some(PAUSE_MUSIC));
        }
        this.start(stay, act, this.framesOf(act, pictures, lasts));
        if (act === 'laugh') this.laughAt(who, table.length > 1 ? this.at(seat.table) : [], 0.2);
    }

    /** Not the same twice running, if there is anything else. */
    private choose({ last }: Pick<Stay, 'last'>, some: ReadonlyArray<readonly [act: string, often: number]>): string | null {
        const often = ([act, much]: readonly [string, number]) => (act === last && some.length > 1 && !isMusic(act) ? 0 : much);
        let left = this.random() * some.reduce((sum, one) => sum + often(one), 0);
        return some.find((one) => often(one) > 0 && (left -= often(one)) <= 0)?.[0] ?? null;
    }

    // ---- what a table does together --------------------------------------------------------------------------------

    /** Who is at that table and awake, and not talking with the owner. */
    private at(table: PaintedTable): Walker[] {
        return this.seats.flatMap(({ by, table: one }) => (one === table && by?.stay && by.stay.seat?.table === table && !by.held && by.stay.act !== 'doze' ? [by] : []));
    }

    private gather(party: Party, seconds: number, late: boolean, rhythm: Rhythm): void {
        const { table, seats } = party;
        if ((this.music.get(table) ?? 0) > this.now) return;
        // Somebody always begins: whoever rested longest.
        party.still = seats.some(({ by }) => isBusy(by?.stay ?? null)) ? 0 : party.still + seconds;
        if (party.still > rhythm.still / LIVELINESS) {
            const rested = this.at(table).filter(({ stay }) => !stay!.cue).sort((a, b) => a.stay!.wait - b.stay!.wait)[0];
            if (rested) rested.stay!.wait = party.still = 0;
        }
        party.next -= seconds;
        if (party.next > 0) return;
        const all = this.at(table);
        if (all.some((who) => [...this.can(who).keys()].some(isMusic))) return void (party.next = 5);
        if (!party.doing) this.beginTogether(party, all, rhythm);
        const next = party.doing && this.goOn(party.doing, all, rhythm);
        if (next === null) party.doing = null;
        party.next = next ?? this.some(rhythm.pause) / LIVELINESS;
    }

    private beginTogether(party: Party, all: readonly Walker[], rhythm: Rhythm): void {
        const who = (act: string) => all.filter((one) => this.can(one).has(act));
        const [talk, toast, cards] = [who('turn'), who('drink'), who('cards')];
        const those: Record<Together, readonly Walker[]> = { talk, joke: talk, toast, cards };
        const what = this.choose({ last: null }, Object.entries(rhythm.together).filter(([one]) => those[one as Together].length > 1)) as Together | null;
        if (!what) return;
        const one = those[what][Math.floor(this.random() * those[what].length)];
        const left = what === 'talk' ? this.some(TALK.turns) : what === 'cards' ? this.some(CARDS.plays) : 1;
        party.doing = { what, left: Math.round(left), one, other: this.nearest(one, those[what]) };
    }

    /** The next word, card or toast, and the seconds until the one after it; null when that was all. */
    private goOn(doing: NonNullable<Party['doing']>, all: readonly Walker[], rhythm: Rhythm): number | null {
        const { what, one, other } = doing;
        if (doing.left <= 0 || !all.includes(one) || !all.includes(other)) return null;
        if (what === 'toast') {
            doing.left = 0;
            return this.toast(one, all.filter((who) => this.can(who).has('drink')));
        }
        // They finish their mouthful first.
        if (isBusy(one.stay) && !isSmall(one.stay!.act)) return 0.25;
        doing.left--;
        const others = all.filter((who) => who !== one);
        if (what === 'cards') {
            const players = this.round(one, all.filter((who) => this.can(who).has('cards')));
            const looks = this.some(CARDS.looks);
            this.cue(one, 'cards', 0, () => [['rest', looks, { nod: 0.9, lean: 0.2 }], ...this.framesOf('cards', this.can(one).get('cards')!)]);
            for (const who of others) this.listen(who, looks + this.some(CARDS.see), rhythm.listen);
            if (doing.left === 0 && this.random() < TALK.laughs) this.laughAt(one, all, looks + 0.6, rhythm.listen);
            [doing.one, doing.other] = [players[1], players[2 % players.length]];
            return looks + 0.7 + this.some(CARDS.next) / LIVELINESS;
        }
        const long = this.some(TALK.speaks) * (what === 'joke' ? 1.3 : 1);
        const from = this.some(TALK.answers);
        this.cue(one, 'turn', from, () => this.speech(one, long));
        for (const who of others) this.listen(who, from + long * this.some([0.25, 0.8]), who === other ? 1 : rhythm.listen);
        if (what === 'joke' || (doing.left === 0 && this.random() < TALK.laughs)) this.laughAt(one, all, from + long, rhythm.listen);
        // Now and then a third one answers.
        const third = others.filter((who) => who !== other && this.can(who).has('turn'));
        doing.other = one;
        doing.one = third.length > 0 && this.random() < 0.25 ? third[Math.floor(this.random() * third.length)] : other;
        return from + long;
    }

    private cue(who: Walker, act: string, after: number, frames?: () => Frame[]): void {
        const stay = who.stay!;
        if (!stay.cue?.asked) stay.cue = { act, in: after, frames };
    }

    /** Whoever does not speak shows that they are there: a nod, a look, leaning in. */
    private listen(who: Walker, after: number, share: number): void {
        const stay = who.stay!;
        if (stay.cue || this.random() > share) return;
        const act = this.choose({ last: stay.last }, [['nod', 3], ['lean', 2], ['look', 1.5]])!;
        this.cue(who, act, after, () => this.small(who, act));
    }

    /** So many of the others laugh too, each a little later. */
    private laughAt(one: Walker, all: readonly Walker[], after: number, share = 1): void {
        for (const who of all) if (who !== one && this.can(who).has('laugh') && this.random() < LAUGH.answers * share) this.cue(who, 'laugh', after + this.some(LAUGH.after));
    }

    private speech(who: Walker, long: number): Frame[] {
        const [hands, held] = [this.can(who).get('talk'), WAYS.turn.body];
        const out: Frame[] = [];
        for (let left = long, k = 0; left > 0.15; k++) {
            const next: Frame[] = k % 2 === 0 ? [['turn_0', Math.min(left, this.some(WAYS.turn.stays)), held]] : hands ? this.framesOf('talk', hands) : [['rest', this.some(WAYS.turn.between!), { ...held, talk: 0.7 }]];
            out.push(...next);
            left -= next.reduce((sum, [, seconds]) => sum + seconds, 0);
        }
        return out;
    }

    /** One mug goes up, then the others round the table; they wait for the last one, clink, and drink. */
    private toast(one: Walker, all: readonly Walker[]): number {
        let from = 0.15;
        const cues = this.round(one, all).map((who) => ({ who, from: (from += this.some(TOAST.each)) }));
        const clink = this.now + from + TOAST.waits;
        for (const { who, from: after } of cues) {
            this.cue(who, 'toast', after, () => {
                const [mug, own] = [this.can(who).get('drink')!, this.can(who).get('toast')];
                const half = Math.floor((mug - 1) / 2);
                const up = own ? `toast_${own - 1}` : `drink_${half}`;
                const way = (k: number): Frame => [own && k < own - 1 ? `toast_${k}` : `drink_${k}`, PICTURE[0] * 1.6, { lean: 0.6 }];
                return [
                    ...Array.from({ length: own ? own - 1 : half }, (_, k) => way(k)),
                    [up, Math.max(0.25, clink - this.now), { lean: 0.75 }],
                    [up, TOAST.clink, { lean: 1.3, nod: 0.3 }],
                    ...this.framesOf('drink', mug).slice(own ? 0 : half),
                ];
            });
        }
        return clink - this.now + 2.2;
    }

    /** Those at a table in their order round it, beginning with one of them. */
    private round(one: Walker, all: readonly Walker[]): Walker[] {
        const [col, row] = [all.reduce((sum, { at }) => sum + at.col, 0) / all.length, all.reduce((sum, { at }) => sum + at.row, 0) / all.length];
        const way = ({ at }: Walker) => Math.atan2(at.row - row, at.col - col);
        const order = [...all].sort((a, b) => way(a) - way(b));
        const from = order.indexOf(one);
        return [...order.slice(from), ...order.slice(0, from)];
    }

    private nearest(one: Walker, all: readonly Walker[]): Walker {
        const far = (who: Walker) => Math.hypot(who.at.col - one.at.col, who.at.row - one.at.row);
        return all.filter((who) => who !== one).reduce((best, who) => (far(who) < far(best) ? who : best));
    }
    /** A couple goes round while they dance, and comes to a stop softly where they are. */
    private circle(who: Walker, stay: Stay, seconds: number): void {
        const circle = stay.seat?.circle;
        if (!circle) return;
        const goes = stay.act === 'dance' && !who.held && stay.frames.reduce((sum, [, one]) => sum + one, 0) > EASE;
        stay.pace = Math.min(1, Math.max(0, stay.pace + ((goes ? 1 : -1) * seconds) / EASE));
        stay.round += (stay.pace * seconds * 2 * Math.PI) / circle.seconds;
        who.at = { col: stay.seat!.col + Math.cos(stay.round) * circle.tiles, row: stay.seat!.row + Math.sin(stay.round) * circle.tiles };
    }
}

/** Somebody on a seat as a thing with a picture: what the drawing puts in front or behind, and what hides whom. */
export function seatedThing(seat: Spot, on: PlacedThing): PlacedThing {
    const { x, y } = toPoint(seat);
    return { ...on, x, foot: y + SITS.down, width: SITTING_WIDTH, height: SITS.up + SITS.down };
}

/** A bench or a stool as large as with somebody on every seat of it, for the order of drawing. */
export function withSitters(thing: PlacedThing, tables: readonly PaintedTable[]): PlacedThing {
    const all = tables.flatMap(({ seats }) => seats.filter((seat) => seat.on === thing.index)).map((seat) => seatedThing(seat, thing));
    if (all.length === 0) return thing;
    const some = [thing, ...all];
    const [left, right] = [Math.min(...some.map((one) => one.x - one.width / 2)), Math.max(...some.map((one) => one.x + one.width / 2))];
    const [top, foot] = [Math.min(...some.map((one) => one.foot - one.height)), Math.max(...some.map((one) => one.foot))];
    return { ...thing, x: (left + right) / 2, width: right - left, foot, height: foot - top };
}

/** Those who always sit there, as things, for whatever asks what stands before a spot. */
export const guestThings = ({ tables = [] }: PaintedRoomData['townspeople'], things: readonly PlacedThing[]): PlacedThing[] =>
    tables.flatMap(({ seats }) => seats.flatMap((seat) => (seat.who === undefined ? [] : things.filter((thing) => thing.index === seat.on).map((thing) => seatedThing(seat, thing)))));

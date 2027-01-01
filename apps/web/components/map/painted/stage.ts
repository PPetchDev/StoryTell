import { indoorAim, indoorZoom, insideRoom, Look, onlyLook, towards, withThem } from '@/lib/painted-indoors';
import { AIM_UP, CLOSEST, distance, keepInside, Light, LIGHTS, LightName, Spot, startZoom, toPoint, toSpot } from '@/lib/painted-room';
import { DoorWay, Push, Town, Usable } from '@/lib/painted-town';
import { PersonFiles } from '@/lib/painted-people';
import { Walker } from '@/lib/painted-walker';
import { Box, clearSpot, leavesAt, Point } from '@/lib/painted-way';
import { RoomFiles } from './files';
import { Badge, EXTRAS, Extra, INDOOR_EXTRAS, Painter, Spark } from './painter';

// Runs a painted Room on its canvas: the clock, the hands (finger, mouse, wheel, keys and pad), the camera, the label's
// place on the screen, and what is left out when the phone is too slow. React draws only what lies on top (painted-room-screen).

/** A finger that moved less than this is a tap. */
const TAP_PX = 10;
const RING_SECONDS = 0.6;
/** Fewer frames a second than this over WATCH_SECONDS, and the next extra goes. */
const SMOOTH = 55;
const WATCH_SECONDS = 2;
/** Opening the Room costs a few slow frames that say nothing about walking. */
const SETTLE_SECONDS = 1.5;
/** The label at first look stands this far above the way to its door, and from whatever else lies on the picture. */
const OVER_WAY = 14;
const WAY_AIR = 8;
/** Half of a painted door, in px of the drawing. */
const DOOR_HALF = 24;
/** How long the phone gets to give the drawing back. */
const RESTORE_MS = 5000;

const KEY_PUSH: Record<string, [number, number]> = { ArrowUp: [0, -1], w: [0, -1], ArrowDown: [0, 1], s: [0, 1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0] };
/** The keys of the Room by where they are, so they work on a Thai keyboard too: there the E key types another letter. */
const KEY_AT: Record<string, string> = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyE: 'e', Equal: '=', Minus: '-' };
/** The key by its place; by what it types only when it has no place (some phones' own keyboards) or is none of the above. */
export const keyOf = ({ key, code }: { key: string; code: string }) => KEY_AT[code] ?? (/^[a-z]$/i.test(key) ? (code ? '' : key.toLowerCase()) : key);
export const isWalkingKey = (key: string) => key in KEY_PUSH;

export interface Speed {
    fps: number;
    /** The slowest 2 seconds so far. */
    lowest: number;
    without: readonly Extra[];
}

export interface StageEvents {
    /** The label moved to another thing, or its words changed. */
    label(label: { usable: Usable; words: string } | null): void;
    /** Until the owner's first step: the first open door, when it is not the one with the label; 'none' when no door is open. */
    way(way: { usable: Usable; words: string } | 'none' | null): void;
    /** Somebody who cannot be used was tapped. */
    inTheWay(who: { name: string }): void;
    /** The owner first moved: the hint has been read. */
    walked(): void;
    /** A tap on the picture while the talk box is open. */
    tappedWhileTalking(): void;
    /** The hint would lie over the owner at the bottom: how far down it goes instead, under the title; null at the bottom. */
    hintAt(top: number | null): void;
    speed(speed: Speed): void;
    /** The phone dropped the drawing and it did not come back. */
    lost(): void;
    /** It came back after all, after `lost`. */
    back(): void;
}

/** What lies over the picture, for the label to stay clear of. */
export interface Overlay {
    label: HTMLElement | null;
    way: HTMLElement | null;
    chip: HTMLElement | null;
    top: HTMLElement | null;
    hint: HTMLElement | null;
    pad: HTMLElement | null;
}

export class Stage {
    private painter: Painter;
    private frame = 0;
    private last = 0;
    private width = 1;
    private height = 1;
    /** 1 as far out as it goes, to CLOSEST. */
    private closer = 1;
    private camera = { x: 0, y: 0 };
    private placed = false;
    private light: Light;
    private inLook: Look;
    private lightTo: LightName;
    private readonly keys = new Set<string>();
    private pad: Push | null = null;
    private readonly fingers = new Map<number, { x: number; y: number; fromX: number; fromY: number }>();
    private pinch: { apart: number; closer: number } | null = null;
    private tapIs: 'tap' | 'nothing' = 'nothing';
    private sparks: Spark[] = [];
    private ring: { at: Spot; left: number } | null = null;
    private labelIs: { usable: Usable | null; words: string } = { usable: null, words: '' };
    private labelSize = { width: 0, height: 0 };
    private wayIs: { door: DoorWay | 'none' | null; words: string; size: { width: number; height: number }; spots: readonly Spot[] } = { door: null, words: '', size: { width: 0, height: 0 }, spots: [] };
    /** Where its label stands, and what for: it stays there while that is free. */
    private wayAt: { wanted: Point; at: Point } | null = null;
    private bars: { top: number; hint: DOMRect | null; pad: DOMRect | null; box: DOMRect } | null = null;
    private hintTop: number | null = null;
    private chipOver: Walker | null = null;
    private without = new Set<Extra>();
    private watch = { from: 0, frames: 0, settle: SETTLE_SECONDS };
    private lowest = Infinity;
    private readonly observer: ResizeObserver;
    private restore: ReturnType<typeof setTimeout> | null = null;
    private over = false;
    private adding: Promise<void> = Promise.resolve();
    private toldLost = false;
    private tile = '';

    /** Use `open`, which also puts the pictures on the graphics card. */
    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly picture: HTMLElement,
        private readonly town: Town,
        private readonly files: RoomFiles,
        private readonly badges: readonly Badge[],
        private readonly overlay: () => Overlay,
        light: LightName,
        private readonly events: StageEvents,
    ) {
        this.painter = new Painter(canvas, files.data);
        this.light = { ...LIGHTS[light], colour: [...LIGHTS[light].colour] };
        this.inLook = onlyLook(light);
        this.lightTo = light;
        this.observer = new ResizeObserver(() => this.size());
    }

    static async open(...from: ConstructorParameters<typeof Stage>): Promise<Stage> {
        const stage = new Stage(...from);
        try {
            await stage.painter.show(stage.files, stage.badges);
        } catch (error) {
            stage.painter.dispose();
            throw error;
        }
        stage.begin();
        return stage;
    }

    private begin(): void {
        const { canvas, picture } = this;
        this.observer.observe(picture);
        this.size();
        picture.addEventListener('pointerdown', this.onDown);
        picture.addEventListener('pointermove', this.onMove);
        picture.addEventListener('pointerup', this.onUp);
        picture.addEventListener('pointercancel', this.onCancel);
        picture.addEventListener('wheel', this.onWheel, { passive: false });
        picture.addEventListener('blur', this.letGo);
        window.addEventListener('blur', this.letGo);
        document.addEventListener('visibilitychange', this.onVisible);
        canvas.addEventListener('webglcontextlost', this.onLost);
        canvas.addEventListener('webglcontextrestored', this.onRestored);
        // The first frame at once, so the picture is there before it fades in.
        this.draw(performance.now());
    }

    close(): void {
        this.over = true;
        cancelAnimationFrame(this.frame);
        if (this.restore) clearTimeout(this.restore);
        const { canvas, picture } = this;
        this.observer.disconnect();
        picture.removeEventListener('pointerdown', this.onDown);
        picture.removeEventListener('pointermove', this.onMove);
        picture.removeEventListener('pointerup', this.onUp);
        picture.removeEventListener('pointercancel', this.onCancel);
        picture.removeEventListener('wheel', this.onWheel);
        picture.removeEventListener('blur', this.letGo);
        window.removeEventListener('blur', this.letGo);
        document.removeEventListener('visibilitychange', this.onVisible);
        canvas.removeEventListener('webglcontextlost', this.onLost);
        canvas.removeEventListener('webglcontextrestored', this.onRestored);
        this.painter.dispose();
    }

    /** Somebody whose picture has come. One after the other, so that no frame waits for two. */
    add(one: PersonFiles): Promise<void> {
        const next = this.adding.then(() => this.addNow(one));
        this.adding = next.catch(() => {});
        return next;
    }

    private async addNow(one: PersonFiles): Promise<void> {
        // The drawing may be dropped and made again meanwhile: the new one takes whoever is in the files, too.
        let painter: Painter;
        do {
            painter = this.painter;
            await painter.add(one);
        } while (painter !== this.painter);
        if (this.over || this.files.people.includes(one)) return;
        this.files.people.push(one);
        this.town.join(Object.keys(one.atlas.rects));
    }

    // ---- the drawing dropped by the phone -----------------------------------------------------------------------

    private readonly onLost = (event: Event) => {
        event.preventDefault();
        cancelAnimationFrame(this.frame);
        this.restore = setTimeout(this.tellLost, RESTORE_MS);
    };

    private readonly tellLost = () => {
        if (this.over) return;
        this.toldLost = true;
        this.events.lost();
    };

    private readonly onRestored = async () => {
        if (this.restore) clearTimeout(this.restore);
        try {
            const painter = new Painter(this.canvas, this.files.data);
            await painter.show(this.files, this.badges);
            if (this.over) return painter.dispose();
            this.painter = painter;
            this.last = 0;
            this.draw(performance.now());
            if (this.toldLost) this.events.back();
            this.toldLost = false;
        } catch {
            this.tellLost();
        }
    };

    // ---- size, closer and further -------------------------------------------------------------------------------

    private size(): void {
        const { width, height } = this.picture.getBoundingClientRect();
        if (width === 0 || height === 0) return;
        const turned = width !== this.width || height !== this.height;
        this.width = width;
        this.height = height;
        const sharp = Math.min(this.without.has('sharp') ? 1.5 : 2, window.devicePixelRatio || 1);
        const [w, h] = [Math.round(width * sharp), Math.round(height * sharp)];
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
        }
        this.bars = null;
        // A turned phone looks straight at the owner again.
        if (turned) this.placed = false;
    }

    /** Something over the picture came, went or changed size. */
    overlayChanged(): void {
        this.bars = null;
    }

    private get zoom(): number {
        const { art, indoors } = this.files.data;
        return (indoors ? indoorZoom(this.width, this.height, indoors) : startZoom(this.width, this.height, art)) * this.closer;
    }

    /** Where the camera looks with the owner where they are. */
    private get aim(): { x: number; y: number } {
        const { art, indoors } = this.files.data;
        const { zoom } = this;
        const { at } = this.town.owner;
        // The way out is in the first look, and the camera as ever from the first step on.
        if (indoors) {
            const [width, height] = [this.width / zoom, this.height / zoom];
            const look = indoorAim(at, AIM_UP, width, height, this.closer, indoors, this.town.stepped ? null : (this.town.wayOut?.door ?? null));
            const { current } = this.town;
            return current?.kind === 'character' ? withThem(look, current.home, at, width, height, indoors) : look;
        }
        const { x, y } = toPoint(at);
        return keepInside(x, y - AIM_UP, this.width / zoom, this.height / zoom, art);
    }

    look(times: number): void {
        this.closer = Math.min(CLOSEST, Math.max(1, this.closer * times));
    }

    private readonly onWheel = (event: WheelEvent) => {
        event.preventDefault();
        if (event.deltaY !== 0) this.look(event.deltaY < 0 ? 1.1 : 1 / 1.1);
    };

    // ---- hands --------------------------------------------------------------------------------------------------

    /** Returns whether the key was a walking or a looking one. */
    keyDown(key: string): boolean {
        if (key === '+' || key === '=') this.look(1.1);
        else if (key === '-') this.look(1 / 1.1);
        else if (isWalkingKey(key)) {
            this.keys.add(key);
            this.events.walked();
            // With reduced motion a key is a tile, however short the press.
            if (this.town.reduced && this.held) this.town.tapPush(this.held);
        } else return false;
        return true;
    }

    keyUp(key: string): void {
        this.keys.delete(key);
    }

    /** The pad: held until `padUp`; a short tap is one tile. */
    padDown(push: Push): void {
        this.pad = push;
        this.town.tapPush(push);
        this.events.walked();
    }

    padUp(): void {
        this.pad = null;
    }

    /** Every key and the pad are up: the talk box took the hands, or the page did. */
    readonly letGo = () => {
        this.keys.clear();
        this.pad = null;
    };

    private get held(): Push | null {
        if (this.pad) return this.pad;
        let [x, y] = [0, 0];
        for (const key of this.keys) {
            x += KEY_PUSH[key][0];
            y += KEY_PUSH[key][1];
        }
        [x, y] = [Math.sign(x), Math.sign(y)];
        // Straight on the screen is half and half on the ground; a corner of the screen is along it.
        const [cols, rows] = [x + y, y - x];
        return cols === 0 && rows === 0 ? null : { cols: Math.sign(cols), rows: Math.sign(rows) };
    }

    private readonly onDown = (event: PointerEvent) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.picture.setPointerCapture(event.pointerId);
        this.fingers.set(event.pointerId, { x: event.clientX, y: event.clientY, fromX: event.clientX, fromY: event.clientY });
        this.tapIs = this.fingers.size === 1 ? 'tap' : 'nothing';
        if (this.fingers.size === 2) this.pinch = { apart: this.apart(), closer: this.closer };
    };

    private apart(): number {
        const [a, b] = [...this.fingers.values()];
        return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    }

    private readonly onMove = (event: PointerEvent) => {
        const finger = this.fingers.get(event.pointerId);
        if (!finger) return;
        finger.x = event.clientX;
        finger.y = event.clientY;
        if (Math.hypot(finger.x - finger.fromX, finger.y - finger.fromY) >= TAP_PX) this.tapIs = 'nothing';
        if (this.pinch && this.fingers.size === 2) this.look((this.pinch.closer * this.apart()) / this.pinch.apart / this.closer);
    };

    private readonly onUp = (event: PointerEvent) => {
        const known = this.fingers.delete(event.pointerId);
        if (this.fingers.size < 2) this.pinch = null;
        if (known && this.fingers.size === 0 && this.tapIs === 'tap') this.tapAt(event.clientX, event.clientY);
    };

    private readonly onCancel = (event: PointerEvent) => {
        this.fingers.delete(event.pointerId);
        this.pinch = null;
        this.tapIs = 'nothing';
    };

    private tapAt(clientX: number, clientY: number): void {
        const { town } = this;
        if (town.busy) {
            this.events.tappedWhileTalking();
            return;
        }
        this.events.walked();
        const box = this.picture.getBoundingClientRect();
        const x = this.camera.x + (clientX - box.left - this.width / 2) / this.zoom;
        const y = this.camera.y + (clientY - box.top - this.height / 2) / this.zoom;
        // Somebody first, the one in front of the others; then a thing, then a door in the painted wall, then the ground.
        const hit = (who: Walker) => {
            const at = toPoint(who.at);
            return Math.abs(at.x - x) < 17 && y < at.y + 6 && y > at.y - 68;
        };
        const front = town.everyone.filter((who) => who !== town.owner && who.shown === 1 && hit(who)).sort((a, b) => toPoint(b.at).y - toPoint(a.at).y)[0];
        const somebody = front && town.usableOf(front);
        if (front && !somebody && 'id' in front) {
            this.chipOver = front;
            this.events.inTheWay(front as (typeof town.characters)[number]);
            return;
        }
        const thing = this.painter.thingAt(x, y);
        const wall = (usable: Usable) => {
            const spot = town.spotOf(usable);
            const at = toPoint(spot);
            const high = usable.kind === 'door' ? usable.door.tapHeight : usable.kind === 'thing' ? usable.use.tapHeight : undefined;
            return high !== undefined && Math.abs(at.x - x) < 34 && y < at.y + 8 && y > at.y - high;
        };
        const usable = front ? somebody : ((thing && town.things.find((one) => one.kind === 'thing' && one.use.key === thing.use)) ?? [...town.doors, ...town.things].find(wall));
        const to = usable ? town.walkToUse(usable) : town.walkTo(toSpot(x, y));
        if (to && !town.reduced) this.ring = { at: { ...to }, left: RING_SECONDS };
    }

    // ---- light, sparks, chip ------------------------------------------------------------------------------------

    setLight(light: LightName): void {
        this.lightTo = light;
    }

    private dim(passed: number): void {
        const to = LIGHTS[this.lightTo];
        // Nearly all of the way in 1.5 seconds.
        const part = this.town.reduced ? 1 : 1 - Math.exp(-passed * 2.6);
        if (this.inLook[this.lightTo] < 1) this.inLook = towards(this.inLook, this.lightTo, part);
        const mix = (from: number, end: number) => from + (end - from) * part;
        this.light = {
            colour: [0, 1, 2].map((i) => mix(this.light.colour[i], to.colour[i])) as Light['colour'],
            glow: mix(this.light.glow, to.glow),
            lamps: mix(this.light.lamps, to.lamps),
            sun: mix(this.light.sun, to.sun),
        };
    }

    effect(kind: 'splash' | 'hearts', at: Spot): void {
        if (this.town.reduced) return;
        const { x, y } = toPoint(at);
        const some = (from: number, size: number) => from + Math.random() * size;
        for (let i = 0; i < (kind === 'splash' ? 26 : 9); i++) {
            this.sparks.push(
                kind === 'splash'
                    ? { x, y: y - 40, vx: some(-45, 90), vy: -some(60, 90), left: 0.9, falls: 190, colour: [190, 230, 255] }
                    : { x: x + some(-12, 24), y: y - 60, vx: some(-11, 22), vy: -some(28, 22), left: 1.4, falls: 0, colour: [255, 190, 170] },
            );
        }
    }

    // ---- a frame ------------------------------------------------------------------------------------------------

    private readonly onVisible = () => {
        this.letGo();
        this.last = 0;
        this.watch = { from: 0, frames: 0, settle: SETTLE_SECONDS };
    };

    private readonly draw = (now: number) => {
        this.frame = requestAnimationFrame(this.draw);
        const passed = this.last === 0 ? 0 : Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        const { town } = this;
        town.step(passed, this.held);

        const zoom = this.zoom;
        const width = this.width / zoom;
        const height = this.height / zoom;
        const { aim } = this;
        const { art, indoors } = this.files.data;
        const part = this.placed && !town.reduced ? 1 - Math.exp(-passed * 5) : 1;
        this.placed = true;
        this.camera.x += (aim.x - this.camera.x) * part;
        this.camera.y += (aim.y - this.camera.y) * part;
        // Closer or further, the edge stays out of sight while the camera is still on its way.
        this.camera = indoors ? insideRoom(this.camera.x, this.camera.y, width, height, indoors) : keepInside(this.camera.x, this.camera.y, width, height, art);

        this.dim(passed);
        this.sparks = this.sparks.filter((spark) => (spark.left -= passed) > 0);
        for (const spark of this.sparks) {
            spark.x += spark.vx * passed;
            spark.y += spark.vy * passed;
            spark.vy += spark.falls * passed;
        }
        if (this.ring && (this.ring.left -= passed) <= 0) this.ring = null;

        this.painter.draw(town, { ...this.camera, width, height, time: now / 1000, passed, light: this.light, look: this.inLook, still: town.reduced, without: this.without, sparks: this.sparks, ring: this.ring });
        this.label(zoom);
        this.watchSpeed(now, passed);

        const tile = `${Math.round(town.owner.at.col * 2) / 2},${Math.round(town.owner.at.row * 2) / 2}`;
        if (tile !== this.tile) this.picture.dataset.tile = this.tile = tile;
        if (this.picture.dataset.facing !== town.owner.face) this.picture.dataset.facing = town.owner.face;
    };

    /** Keeps the label over its thing, inside the screen and clear of the bars; and the chip over whoever is in the way. */
    private label(zoom: number): void {
        const { town } = this;
        const usable = town.busy ? null : town.current;
        const words = usable ? town.label(usable) : '';
        const overlay = this.overlay();
        if (usable !== this.labelIs.usable || words !== this.labelIs.words) {
            this.labelIs = { usable, words };
            this.labelSize.width = 0;
            this.events.label(usable ? { usable, words } : null);
        }
        const { box, top, hint, pad } = this.measured(overlay);
        this.placeHint(overlay);
        const place = (element: HTMLElement, over: Spot, up: number, size: { width: number; height: number }, others: readonly Box[] = []) => {
            const point = toPoint(over);
            const clamp = (value: number, from: number, to: number) => Math.max(from, Math.min(to, value));
            const x = clamp((point.x - this.camera.x) * zoom + this.width / 2 - size.width / 2, 10, this.width - size.width - 10);
            let y = clamp((point.y - up - this.camera.y) * zoom + this.height / 2 - size.height, top - box.top + 8, this.height - size.height - 10);
            for (const corner of [hint, pad]) {
                if (!corner || corner.width === 0) continue;
                const beside = x + size.width + 8 < corner.left - box.left || x > corner.right - box.left + 8;
                if (beside) continue;
                // The hint may be up under the title.
                if (corner.top - box.top < this.height / 2) y = Math.max(y, corner.bottom - box.top + 8);
                else if (y + size.height + 8 > corner.top - box.top) y = Math.min(y, corner.top - box.top - size.height - 8);
            }
            // Up or to the side of them, not down over whom it is about.
            const above = { ...this.areaUnder(top - box.top), bottom: y + size.height };
            const at = (others.length > 0 && clearSpot({ x, y }, size, above, [...others, ...this.barsOver(overlay)], WAY_AIR)) || { x, y };
            element.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
            element.style.visibility = 'visible';
            return { left: at.x, top: at.y, right: at.x + size.width, bottom: at.y + size.height };
        };
        let labelBox: Box | null = null;
        if (usable && overlay.label && overlay.label.dataset.words === words) {
            if (this.labelSize.width === 0) this.labelSize = { width: overlay.label.offsetWidth, height: overlay.label.offsetHeight };
            labelBox = place(overlay.label, town.spotOf(usable), usable.height, this.labelSize, this.keepers());
        }
        if (this.chipOver && overlay.chip) place(overlay.chip, this.chipOver.at, 78, { width: overlay.chip.offsetWidth, height: overlay.chip.offsetHeight });
        this.wayOut(zoom, overlay, labelBox);
    }

    /** Whoever opens the Room sees a way out of it: the label of its first open door, where the way there leaves the screen, until their first step. */
    private wayOut(zoom: number, overlay: Overlay, labelBox: Box | null): void {
        const { town } = this;
        const first = town.wayOut ?? 'none';
        const door = town.stepped || town.busy || first === town.current ? null : first;
        const words = door && door !== 'none' ? town.label(door) : '';
        if (door !== this.wayIs.door || words !== this.wayIs.words) {
            this.wayIs = { door, words, size: { width: 0, height: 0 }, spots: door && door !== 'none' ? town.wayTo(door.door) : [] };
            this.wayAt = null;
            this.events.way(door && door !== 'none' ? { usable: door, words } : door);
        }
        const element = overlay.way;
        if (!door || door === 'none' || !element || element.dataset.words !== words) return;
        if (this.wayIs.size.width === 0) this.wayIs.size = { width: element.offsetWidth, height: element.offsetHeight };
        const { size } = this.wayIs;
        const { box, top } = this.measured(overlay);
        const onScreen = (spot: Spot, up = 0) => {
            const { x, y } = toPoint(spot);
            return { x: (x - this.camera.x) * zoom + this.width / 2, y: (y - up - this.camera.y) * zoom + this.height / 2 };
        };
        const end = leavesAt(this.wayIs.spots.map((spot) => onScreen(spot)), { left: 0, top: top - box.top, right: this.width, bottom: this.height });
        const over = end.leaves ? { x: end.x, y: end.y - OVER_WAY } : onScreen(town.spotOf(door), door.height);
        const wanted = { x: over.x - size.width / 2, y: over.y - size.height };
        // Pushed away by another label, it does not come to lie over the very door it names.
        const foot = onScreen(town.spotOf(door));
        const itself = this.files.data.indoors && !end.leaves ? [{ left: foot.x - DOOR_HALF * zoom, top: over.y + WAY_AIR, right: foot.x + DOOR_HALF * zoom, bottom: foot.y }] : [];
        const others = [...itself, this.inPicture(this.onPage(town.owner)), ...this.keepers(), ...this.barsOver(overlay), ...(labelBox ? [labelBox] : [])];
        const area = this.areaUnder(top - box.top);
        const before = this.wayAt;
        // Beside somebody's label that walks about it does not follow every step of theirs.
        const stays = before !== null && Math.hypot(before.wanted.x - wanted.x, before.wanted.y - wanted.y) < 1 && clearSpot(before.at, size, area, others, WAY_AIR - 1);
        const at = stays && Math.hypot(stays.x - before!.at.x, stays.y - before!.at.y) < 0.5 ? before!.at : clearSpot(wanted, size, area, others, WAY_AIR);
        this.wayAt = at && { wanted, at };
        element.style.visibility = at ? 'visible' : 'hidden';
        if (at) element.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    }

    /** Whoever stands on a spot of their own, such as behind their counter: no label lies over them. */
    private keepers(): Box[] {
        return this.town.characters.flatMap((one) => (one.home ? [this.inPicture(this.onPage(one))] : []));
    }

    private barsOver(overlay: Overlay): Box[] {
        const { hint, pad } = this.measured(overlay);
        return [hint, pad].flatMap((one) => (one && one.width > 0 ? [this.inPicture(one)] : []));
    }

    /** Where a label may lie, with the title ending at `top`. */
    private areaUnder(top: number): Box {
        return { left: 10, top: top + 8, right: this.width - 10, bottom: this.height - 10 };
    }

    private inPicture(one: Box): Box {
        const { box } = this.measured(this.overlay());
        return { left: one.left - box.left, top: one.top - box.top, right: one.right - box.left, bottom: one.bottom - box.top };
    }

    private measured(overlay: Overlay): NonNullable<Stage['bars']> {
        return (this.bars ??= {
            box: this.picture.getBoundingClientRect(),
            top: overlay.top?.getBoundingClientRect().bottom ?? 0,
            hint: overlay.hint?.getBoundingClientRect() ?? null,
            pad: overlay.pad?.getBoundingClientRect() ?? null,
        });
    }

    /** Somebody on the page, from head to foot. */
    private onPage(who: Walker, camera: { x: number; y: number } = this.camera): Box {
        const { zoom } = this;
        const picture = this.measured(this.overlay()).box;
        const at = toPoint(who.at);
        const x = picture.left + (at.x - camera.x) * zoom + this.width / 2;
        const y = picture.top + (at.y - camera.y) * zoom + this.height / 2;
        return { left: x - 18 * zoom, right: x + 18 * zoom, top: y - 66 * zoom, bottom: y + 4 * zoom };
    }

    /** Where the talk box goes when it would lie over the owner at the bottom, in px from the top of the picture; else null. */
    talkTop(atBottom: DOMRect): number | null {
        const { box, top } = this.measured(this.overlay());
        // With the camera where it will come to rest.
        const owner = this.onPage(this.town.owner, this.aim);
        if (atBottom.left >= owner.right || atBottom.right <= owner.left) return null;
        // On a small phone a long line may reach the owner from either end: then the end that hides less of them.
        const hidden = Math.min(owner.bottom, box.bottom) - atBottom.top;
        const hiddenByTop = top + 8 + atBottom.height - owner.top;
        return hidden > 0 && hiddenByTop < hidden ? top - box.top + 8 : null;
    }

    private placeHint(overlay: Overlay): void {
        const { box, top, hint, pad } = this.measured(overlay);
        let to: number | null = null;
        if (hint && pad && hint.height > 0) {
            // Its foot is level with the pad's, and nothing under it is worth seeing. Once up, it comes down only when the owner is well clear.
            const owner = this.onPage(this.town.owner);
            const air = this.hintTop === null ? 4 : 28;
            if (hint.left < owner.right + air && hint.right > owner.left - air && pad.bottom - hint.height < owner.bottom + air) to = top - box.top + 8;
        }
        if (to === this.hintTop) return;
        this.hintTop = to;
        this.events.hintAt(to);
    }

    private watchSpeed(now: number, passed: number): void {
        const { watch } = this;
        if (watch.settle > 0) {
            watch.settle -= passed;
            watch.from = now;
            watch.frames = 0;
            return;
        }
        watch.frames++;
        const seconds = (now - watch.from) / 1000;
        if (seconds < WATCH_SECONDS) return;
        const fps = watch.frames / seconds;
        this.lowest = Math.min(this.lowest, fps);
        watch.from = now;
        watch.frames = 0;
        const next = (this.files.data.indoors ? INDOOR_EXTRAS : EXTRAS).find((extra) => !this.without.has(extra));
        if (fps < SMOOTH && next) {
            this.without.add(next);
            if (next === 'sharp') this.size();
            this.picture.dataset.without = [...this.without].join(' ');
        }
        this.events.speed({ fps, lowest: this.lowest, without: [...this.without] });
    }

    /** For a tap on a row of In this room: the owner walks there, as after a tap on the thing itself. */
    walkToUse(usable: Usable): void {
        this.events.walked();
        const to = this.town.walkToUse(usable);
        if (to && !this.town.reduced && distance(to, this.town.owner.at) > 0.5) this.ring = { at: { ...to }, left: RING_SECONDS };
    }
}

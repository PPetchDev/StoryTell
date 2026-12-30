import { pictureOf } from '@/lib/painted-picture';
import { streakOf, Streak } from '@/lib/painted-river';
import { DrawOrder, Face, hides, Light, PaintedArt, PlacedThing, placeThings, Spot, toPoint } from '@/lib/painted-room';
import { blend, fillPools, Look, onlyLook, PaintedIndoors, PaintedPool, poolMap } from '@/lib/painted-indoors';
import { banksNow, fliesNow, FLIES_STAND_AT, PaintedFireflies, PaintedFlame, PaintedLantern, PaintedMist, PaintedSteam, puffsNow, Swinging, swayNow, swingOn } from '@/lib/painted-moves';
import { Town } from '@/lib/painted-town';
import { gust, lean } from '@/lib/painted-wind';
import { Atlas, Rect, RoomFiles } from './files';
import { INDOOR_BACKGROUND, INDOOR_PIECE, IndoorLight } from './indoors';
import { BREATH, LightPools } from './pools';

// Draws a painted Room with WebGL (brief 2026-12-29-valcrest-painted-room-brief, sections 8 to 10). A frame is two draw
// calls: the background, then every thing, person, shadow and light from one atlas, back to front.
//
// The prototype laid the Time of day, the windows' glow, the sun and the dark corners over the finished picture, one full
// screen after the other, and blurred the live page. Each of those is "times this, plus that", so here the shader does them
// to every piece as it is drawn, which gives the same colours for one pass. The blur at the top and bottom reads the
// smaller copies the graphics card keeps of each picture (mipmaps), made once.
//
// What moves by itself (brief 2026-12-29-valcrest-round-2-brief, section 4) is worked out in the shader as well: the river
// and the fountain from two small masks, the leaves by bending their own picture, the smoke, the mist
// and the steam out of nothing.

/** What goes first when a phone is too slow, in the briefs' order. The fountain never goes. */
export const EXTRAS = ['streaks', 'glints', 'tremble', 'puffs', 'motes', 'rays', 'sway', 'sharp', 'blur'] as const;
export type Extra = (typeof EXTRAS)[number];
/** Indoors there is only this to leave out. */
export const INDOOR_EXTRAS: readonly Extra[] = ['sharp'];

/** Free px around each picture of the atlas (scripts/painted-room-art.py); one of a given size needs only its soft edge. */
const AIR = 12;
const EDGE = 2;
/** Place and map; colour and kind as bytes; then the life and the place in the picture. */
const FLOATS = 4;
const STRIDE = FLOATS * 4 + 8 + 16;
const MOST_PIECES = 2400;

/** Colours of the drawing itself, not of the page around it. */
const SHADOW = [36, 26, 58] as const;
const LIT = [255, 243, 222] as const;
const DIM = [176, 180, 226] as const;
const PLAIN = [255, 255, 255] as const;
/** What the wind moves. */
const LEAFY: ReadonlySet<string> = new Set(['lime', 'oak', 'birch', 'cypress', 'planter', 'bushes', 'bushes-autumn', 'apple']);
/** Px of its picture the water runs a second. The painted strokes lie flat, so straight up or down they go slower. */
const FLOWS: Readonly<Record<Face, readonly [number, number]>> = { se: [26.8, 13.4], sw: [-26.8, 13.4], nw: [-26.8, -13.4], ne: [26.8, -13.4], e: [30, 0], w: [-30, 0], s: [0, 15], n: [0, -15] };
/** How a piece lives; the same numbers are in the shader. */
const LIFE = { none: 0, person: 0.5, leaves: 1, fountain: 2, smoke: 3, streak: 4, veil: 5, flame: 6, firefly: 7 } as const;
/** A firefly's dot is drawn this much larger and brighter, so that its bright middle looks as wide as the data says; and how much of its shine the halo has. */
const FLY = { dot: 1.6, halo: 0.35 };
/** A lantern in the river: half as wide as its piece, in px of the drawing. */
const STREAK_WIDTH = 44;
/** Smoke: puffs a chimney, seconds from start to gone, and how far each rises and drifts, in px of the drawing. */
const SMOKE = { puffs: 6, seconds: 6, rise: 84, drift: 30 };
type Colour = readonly [number, number, number];
/** The light a village lamp lays on whatever is painted round its foot, under its lantern; Valcrest's lamps lay a pale shine instead, which stays. */
const LAMPLIGHT: { of: string } & Pick<PaintedPool, 'across' | 'down' | 'colour'> = { of: 'lamppost', across: 100, down: 62, colour: [0.92, 0.624, 0.336] };
/** How fine its map is, in px of the drawing. */
const LAMPLIGHT_STEP = 6;

const LIGHTING = `
uniform vec3 uColour;
uniform float uGlow;
uniform float uSun;
uniform float uRays;
uniform vec2 uSize;
uniform vec4 uArt;
uniform sampler2D uGlowMap;
uniform float uBlurLevel;
uniform float uBreath;
uniform float uBlur;
uniform sampler2D uLampMap;
uniform vec2 uLampSize;
uniform float uLamps;
uniform sampler2D uHaloMap;
uniform vec2 uHaloSize;
/** A Room that names every light of its own has shines in the air too, and all of them breathe. */
uniform float uHalos;
${BREATH}
vec3 shine(vec2 world) {
    return uHalos > 0.0 ? texture(uHaloMap, (world - uArt.xy) / uHaloSize).rgb * (1.0 + 0.16 * uBreath * breath(world * 5.0, 1.7)) : vec3(0.0);
}

/** 0 sharp to 1 blurred: the top quarter and the bottom fifth, as a lens held over a model. */
float softness(float y) {
    float far = 1.0 - smoothstep(0.0, 1.0, (y - 0.05) / 0.20);
    float near = smoothstep(0.0, 1.0, (y - 0.78) / 0.187);
    return max(far, near) * uBlur;
}
vec4 look(sampler2D map, vec2 at, float y, float keepSharp) {
    vec4 sharp = texture(map, at, -0.6);
    float soft = softness(y) * (1.0 - keepSharp);
    if (soft < 0.01) return sharp;
    // Four taps of a smaller copy: one alone shows its squares.
    float level = uBlurLevel + 0.7 * (1.0 - smoothstep(0.03, 0.15, y));
    vec2 off = exp2(level) * 0.5 / vec2(textureSize(map, 0));
    vec4 blurred = 0.25 * (textureLod(map, at + off, level) + textureLod(map, at - off, level) + textureLod(map, at + vec2(off.x, -off.y), level) + textureLod(map, at + vec2(-off.x, off.y), level));
    return mix(sharp, blurred, soft);
}
/** The Time of day and the windows. Colours are already multiplied with their alpha. */
vec3 lit(vec3 colour, float alpha, vec2 world, bool person) {
    vec3 glow = texture(uGlowMap, (world - uArt.xy) / uArt.zw).rgb * uGlow;
    vec3 light = uColour;
    if (uLamps > 0.0) light += texture(uLampMap, (world - uArt.xy) / uLampSize).rgb * uLamps * (1.0 + 0.05 * uBreath * breath(world, 1.0));
    // Beside a hearth nobody is lit to white; the hue stays. Moonlight is strong in blue alone, which whitens nobody.
    if (person) light *= min(1.0, 1.15 / max(light.r, light.g));
    return min(colour * light + (glow + shine(world)) * alpha, vec3(alpha));
}
/** The low sun from the top left, its rays, and the dark corners. */
vec3 lens(vec3 colour, float alpha, vec2 at) {
    float t = length(at / vec2(1.2, 0.9));
    vec4 warm = t < 0.38 ? mix(vec4(1.0, 0.7686, 0.4314, 1.0) * 0.42, vec4(1.0, 0.6667, 0.3529, 1.0) * 0.12, t / 0.38) : vec4(1.0, 0.6667, 0.3529, 1.0) * 0.12 * clamp((0.62 - t) / 0.24, 0.0, 1.0);
    vec2 along = vec2(0.8829, 0.4695);
    float where = mod(dot((at - 0.5) * uSize, along) / dot(uSize, along) + 0.5, 0.24);
    float ray = 0.055 * clamp((where - 0.09) / 0.02, 0.0, 1.0) * clamp((0.17 - where) / 0.03, 0.0, 1.0) * uRays;
    vec3 sun = (warm.rgb + vec3(1.0, 0.8392, 0.5882) * ray * (1.0 - warm.a)) * uSun;
    float dark = 0.5 * clamp((length((at - vec2(0.5, 0.52)) / vec2(0.9, 0.85)) - 0.55) / 0.45, 0.0, 1.0);
    return (colour * (1.0 - sun) + sun * alpha) * (1.0 - dark) + vec3(0.0706, 0.0392, 0.1333) * dark * alpha;
}`;

/** What lies on the river: the bands of light and the lamps are broken by the same water. */
const WATER = `
float chance(vec2 at) {
    return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
}
/** Soft flat strokes, like the painted ones: 0 to 1, long across the screen and a few px high. */
float strokes(vec2 at) {
    vec2 cell = floor(at);
    vec2 part = smoothstep(0.0, 1.0, at - cell);
    return mix(mix(chance(cell), chance(cell + vec2(1.0, 0.0)), part.x), mix(chance(cell + vec2(0.0, 1.0)), chance(cell + vec2(1.0, 1.0)), part.x), part.y);
}
/** How far the stream has come, in px of the picture. */
uniform vec2 uStream;
vec2 stream(float time) {
    return uStream * time;
}`;

const BACKGROUND_VERTEX = `#version 300 es
uniform vec4 uView;
out vec2 vWorld;
out vec2 vAt;
void main() {
    vec2 at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vAt = at;
    vWorld = uView.xy + at * uView.zw;
    gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
}`;

const BACKGROUND_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uMap;
uniform sampler2D uMask;
uniform float uTime;
uniform float uFlow;
uniform float uGlints;
${LIGHTING}
in vec2 vWorld;
in vec2 vAt;
out vec4 colour;
${WATER}
void main() {
    vec2 at = (vWorld - uArt.xy) / uArt.zw;
    float river = texture(uMask, at).r * uFlow;
    float light = 0.0;
    if (river > 0.01) {
        // The painted water bends slowly; the banks and the boats stay.
        vec2 px = at * vec2(textureSize(uMap, 0));
        float bend = 2.6 * sin(px.y * 0.16 + uTime * 1.9) + 1.6 * sin(px.x * 0.05 + px.y * 0.1 - uTime * 1.3);
        vec2 off = vec2(bend, bend * 0.18) / vec2(textureSize(uMap, 0));
        at += off * min(river, texture(uMask, at + off).r);
        // 20 px of the drawing a second, and a little slower beside it.
        float wide = strokes((px - stream(uTime)) / vec2(64.0, 9.0));
        float fine = strokes((px - stream(uTime) * 0.7) / vec2(38.0, 6.0) + 40.0);
        float both = wide * 0.6 + fine * 0.4;
        // Bands of light and of shade between them; the brightest strokes on top are what a slow phone leaves out.
        light = (smoothstep(0.6, 0.8, both) - 0.3 * smoothstep(0.36, 0.18, both)) * 0.09 + smoothstep(0.7, 0.84, both) * 0.13 * uGlints;
        // As plain at night, when everything on the picture is darker.
        light *= river / max(uColour.b, 0.45);
    }
    vec3 paint = look(uMap, at, vAt.y, 0.0).rgb;
    // None in the dark under a bridge.
    paint = max(paint + light * smoothstep(0.2, 0.4, paint.b) * vec3(0.8, 1.0, 0.95), 0.0);
    colour = vec4(lens(lit(paint, 1.0, vWorld, false), 1.0, vAt), 1.0);
}`;

const PIECE_VERTEX = `#version 300 es
layout(location = 0) in vec2 aPlace;
layout(location = 1) in vec2 aMap;
layout(location = 2) in vec4 aColour;
/** Flat colour in the picture's shape; under the Time of day; adds light instead of covering; never blurred. */
layout(location = 3) in vec4 aKind;
/** How it lives (leaves: 1, and half as much more as the gust is strong), its own moment (leaves: how far they lean), and the place in its picture: 0 to 1, for smoke and streaks -1 to 1. */
layout(location = 4) in vec4 aLife;
uniform vec4 uView;
out vec2 vWorld;
out vec2 vAt;
out vec2 vMap;
out vec4 vColour;
flat out vec4 vKind;
flat out vec2 vLife;
out vec2 vIn;
void main() {
    vWorld = aPlace;
    vLife = aLife.xy;
    vIn = aLife.zw;
    vAt = (aPlace - uView.xy) / uView.zw;
    vMap = aMap;
    vColour = aColour;
    vKind = aKind;
    gl_Position = vec4(vAt.x * 2.0 - 1.0, 1.0 - vAt.y * 2.0, 0.0, 1.0);
}`;

const PIECE_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uMap;
uniform sampler2D uMask;
uniform float uTime;
uniform float uFlow;
uniform sampler2D uRiver;
uniform float uTremble;
uniform float uScale;
${LIGHTING}
in vec2 vWorld;
in vec2 vAt;
in vec2 vMap;
in vec4 vColour;
flat in vec4 vKind;
flat in vec2 vLife;
in vec2 vIn;
out vec4 colour;
${WATER}
/** The crown leans as lib/painted-wind says, its leaves tremble, more in a gust; the trunk stands. Px of the drawing to the right. */
float wind() {
    float up = clamp((0.72 - vIn.y) / 0.72, 0.0, 1.0);
    float push = (vLife.x - 1.0) * 2.0;
    float tremble = 0.9 * sin(uTime * 3.1 - vWorld.x * 0.052 - vWorld.y * 0.075) * min(up * 2.0, 1.0) * uTremble;
    return vLife.y * up + tremble * (1.0 + 1.2 * push);
}
/** A lantern in the river: a warm streak from its near end to where it fades, swaying and broken by the water that runs through it. */
vec4 streak() {
    float river = texture(uRiver, (vWorld - uArt.xy) / uArt.zw).r;
    float time = uTime * uFlow;
    float far = (vLife.y < 0.0 ? -vIn.y : vIn.y) * 0.5 + 0.5;
    float swing = (sin(vWorld.y * 0.23 - time * 2.2 + vLife.y) * 0.14 + sin(vWorld.y * 0.08 + time * 1.2 + vLife.y) * 0.16) * (0.35 + far);
    float across = (vIn.x + swing) / (0.24 + 0.16 * far);
    float body = exp(-across * across);
    float waves = strokes((vWorld * uScale - stream(time) * 0.7) / vec2(30.0, 5.5) + 17.0);
    // In the blur at the edges of the screen the strokes run together.
    float broken = mix(smoothstep(0.32, 0.56, waves), 0.5, softness(vAt.y));
    float shown = smoothstep(0.0, 0.08, far) * (1.0 - smoothstep(0.55, 1.0, far)) * body * broken * river;
    // It half covers the water: light only added to blue would turn white.
    return vec4(mix(vec3(1.0, 0.52, 0.16), vec3(1.0, 0.83, 0.48), body * body * (1.0 - 0.7 * far)), 0.75) * shown;
}
/** Light streaks run down the falling water, rings open where it lands. Added to the paint. */
float fountain() {
    vec2 water = texture(uMask, vIn).rg;
    vec2 px = vIn * vec2(textureSize(uMask, 0));
    float down = (px.y - uTime * 93.0) / 5.0;
    vec2 from = vec2(floor(px.x), mod(floor(down), 400.0));
    float streak = mix(chance(from), chance(vec2(from.x, mod(from.y + 1.0, 400.0))), smoothstep(0.0, 1.0, fract(down))) - 0.5;
    // The mask was measured on the painter's own picture, 1 to 0.53.
    vec2 at = px / 0.53 + vec2(100.0, 27.0);
    float rings = 0.0;
    vec2 lands[4] = vec2[4](vec2(200.0, 338.0), vec2(236.0, 370.0), vec2(407.0, 368.0), vec2(441.0, 338.0));
    for (int i = 0; i < 4; i++) {
        float far = length((at - lands[i]) * vec2(1.0, 2.1));
        for (int k = 0; k < 2; k++) {
            float age = fract(uTime / 2.4 + float(k) * 0.5 + float(i) * 0.23);
            float edge = (far - 6.0 - age * 46.0) / 3.2;
            rings += exp(-edge * edge) * (1.0 - age) * 0.3;
        }
    }
    float shimmer = clamp(sin(at.x * 0.13 + uTime * 1.7) * sin(at.y * 0.31 - uTime * 2.1) - 0.45, 0.0, 1.0) * 0.24;
    return (streak * 0.55 * water.r + (rings + shimmer) * water.g) * uFlow;
}
/** A bank of mist or a puff of steam. Mist lies over the water only. */
vec4 veil() {
    float soft = max(0.0, 1.0 - dot(vIn, vIn));
    return vec4(soft * soft * (vLife.y > 0.5 ? texture(uRiver, (vWorld - uArt.xy) / uArt.zw).r : 1.0));
}
/** A hearth's fire: the tongues sway and stretch, the logs under them do not. */
vec4 flame() {
    float up = 1.0 - vIn.y;
    vec2 tongue = up * uFlow * vec2(0.05 * sin(up * 8.0 - uTime * 7.0) + 0.03 * sin(up * 15.0 - uTime * 11.0 + vIn.x * 9.0), 0.07 * sin(uTime * 5.3 + vIn.x * 11.0));
    vec2 whole = vec2(dFdx(vMap.x) / dFdx(vIn.x), dFdy(vMap.y) / dFdy(vIn.y));
    return look(uMap, vMap + tongue * whole, vAt.y, vKind.w) * (1.0 + 0.08 * uFlow * breath(vWorld, 2.0));
}
/** The dot or the halo of a firefly: round, brightest in its middle. */
vec4 firefly() {
    return vec4(pow(max(0.0, 1.0 - length(vIn)), 1.6) * vLife.y);
}
/** A soft round puff, lit from the upper left. */
vec4 smoke() {
    float far = dot(vIn, vIn);
    float thick = exp(-pow(max(0.0, far + 0.18 * sin(3.0 * atan(vIn.y, vIn.x) + vLife.y)), 2.6));
    vec3 tone = mix(vec3(0.588, 0.541, 0.643), vec3(0.988, 0.973, 0.957), clamp(0.55 - 0.35 * vIn.x - 0.45 * vIn.y, 0.0, 1.0));
    return vec4(tone * (1.0 - 0.45 * pow(min(far, 1.0), 1.5)), 1.0) * thick;
}
void main() {
    vec4 paint;
    if (vLife.x > 6.5) paint = firefly();
    else if (vLife.x > 5.5) paint = flame();
    else if (vLife.x > 4.5) paint = veil();
    else if (vLife.x > 3.5) paint = streak();
    else if (vLife.x > 2.5) paint = smoke();
    else {
        vec2 at = vMap;
        if (vLife.x >= 1.0 && vLife.x < 2.0) at.x -= wind() * uScale * sign(dFdx(vMap.x)) / float(textureSize(uMap, 0).x);
        paint = look(uMap, at, vAt.y, vKind.w);
        if (vLife.x == 2.0) paint.rgb = clamp(paint.rgb + fountain() * paint.a, 0.0, paint.a);
    }
    float alpha = paint.a * vColour.a;
    vec3 rgb = mix(paint.rgb, vec3(paint.a), vKind.x) * vColour.rgb * vColour.a;
    // Lamps shine in the mist on the water; steam is never darker than half.
    if (vLife.x > 4.5 && vLife.x < 5.5) rgb = vLife.y > 0.5 ? min(rgb * uColour + shine(vWorld) * alpha, vec3(alpha)) : rgb * max(uColour, vec3(0.5));
    else if (vKind.y > 0.5) rgb = vKind.z > 0.5 ? rgb * uColour : lit(rgb, alpha, vWorld, vLife.x == 0.5);
    if (vKind.z > 0.5) alpha = 0.0;
    colour = vec4(lens(rgb, alpha, vAt), alpha);
}`;

const UNIFORMS = ['uView', 'uMap', 'uColour', 'uGlow', 'uSun', 'uRays', 'uSize', 'uArt', 'uGlowMap', 'uBlurLevel', 'uBlur', 'uMask', 'uTime', 'uFlow', 'uGlints', 'uTremble', 'uScale', 'uRiver', 'uStream', 'uLampMap', 'uLampSize', 'uLamps', 'uHaloMap', 'uHaloSize', 'uHalos', 'uBreath'] as const;
interface Program {
    program: WebGLProgram;
    at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

export interface Spark {
    x: number;
    y: number;
    vx: number;
    vy: number;
    left: number;
    falls: number;
    colour: Colour;
}

export interface Scene {
    /** The middle of the view and its size, in px of the drawing. */
    x: number;
    y: number;
    width: number;
    height: number;
    /** Seconds, and since the last frame. */
    time: number;
    passed: number;
    light: Light;
    /** The same in parts of day, evening and night, for what a Room's own data gives by them. */
    look: Look;
    still: boolean;
    without: ReadonlySet<Extra>;
    sparks: readonly Spark[];
    ring: { at: Spot; left: number } | null;
}

/** A letter badge or the owner's own, drawn once for a person without a sprite: 2 px to one of the drawing. */
export interface Badge {
    name: string;
    picture: HTMLCanvasElement;
}

const bytesOf = (colour: Colour): Colour => [colour[0] * 255, colour[1] * 255, colour[2] * 255];
/** The atlas has things of the same name. */
const flameName = (picture: string) => `${picture}.webp`;

export class Painter {
    private readonly gl: WebGL2RenderingContext;
    /** Outdoors the two programs, indoors its light, which has its own. */
    private readonly outdoors: { background: Program; pieces: Program } | null = null;
    private readonly indoors: IndoorLight | null = null;
    private readonly nothing: WebGLVertexArrayObject;
    private readonly array: WebGLVertexArrayObject;
    private readonly buffer: WebGLBuffer;
    private readonly bytes = new ArrayBuffer(MOST_PIECES * 4 * STRIDE);
    private readonly floats = new Float32Array(this.bytes);
    /** The same memory, for four bytes at once: every machine a browser runs on has the lowest first. */
    private readonly whole = new Uint32Array(this.bytes);
    private count = 0;
    /** Which pieces are laid over as light, with black as nothing (`screen`): 1 for each. */
    private readonly screens = new Uint8Array(MOST_PIECES);
    private maps: { background: WebGLTexture; things: WebGLTexture; glow: WebGLTexture; water: WebGLTexture; fountain: WebGLTexture; lamps: WebGLTexture } | null = null;
    private rects: Record<string, Rect> = {};
    private atlasSize = { width: 1, height: 1 };
    things: PlacedThing[] = [];
    private order = new DrawOrder([]);
    /** How much of each thing shows: a tree the owner is behind goes to 55%. */
    private shown: number[] = [];
    private onScreen = new Uint8Array(0);
    private streaks: Streak[] = [];
    /** What the map of the lamplight covers, in px of the drawing; null in a Room without such lamps. */
    private lampSize: readonly [number, number] | null = null;
    /** Every light of a Room outdoors that names its own; else null, and its things' lamps shine as in Valcrest. */
    private pools: LightPools | null = null;
    private fire: PaintedFlame | null = null;
    private lanterns: readonly PaintedLantern[] = [];
    private mist: PaintedMist | null = null;
    private fireflies: PaintedFireflies | null = null;
    /** Each with the thing it rises from, by its place in `things`; -1 for none. */
    private steams: Array<{ steam: PaintedSteam; from: number }> = [];
    /** What hangs, by its place in `things`: how it swings, and how often it had been used by the last frame. */
    private readonly swings = new Map<number, Swinging & { used: number }>();
    private flow: readonly [number, number] = [0, 0];
    private chimneys: readonly { x: number; y: number }[] = [];
    private lamps: Array<{ x: number; y: number; size: number; footX: number; footY: number; pool: boolean; seed: number }> = [];
    /** The people who are only a badge: no shadow of a figure, and their own colours. */
    private badges: ReadonlySet<string> = new Set();
    private art: PaintedArt = { width: 1, height: 1, scale: 1, left: 0, top: 0 };
    private readonly motes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), size: 0.4 + Math.random(), phase: Math.random() * 7 }));

    constructor(
        readonly canvas: HTMLCanvasElement,
        room: { indoors?: PaintedIndoors; art: PaintedArt },
    ) {
        const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
        if (!gl) throw new Error('No WebGL 2');
        this.gl = gl;
        if (room.indoors) this.indoors = new IndoorLight(gl, room.indoors, room.art, this.program(BACKGROUND_VERTEX, INDOOR_BACKGROUND).program, this.program(PIECE_VERTEX, INDOOR_PIECE).program);
        else this.outdoors = { background: this.program(BACKGROUND_VERTEX, BACKGROUND_FRAGMENT), pieces: this.program(PIECE_VERTEX, PIECE_FRAGMENT) };
        this.nothing = gl.createVertexArray();
        this.array = gl.createVertexArray();
        this.buffer = gl.createBuffer();
        gl.bindVertexArray(this.array);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, this.bytes.byteLength, gl.STREAM_DRAW);
        const corners = new Uint16Array(MOST_PIECES * 6);
        for (let i = 0; i < MOST_PIECES; i++) corners.set([0, 1, 2, 2, 1, 3].map((corner) => i * 4 + corner), i * 6);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corners, gl.STATIC_DRAW);
        for (const [at, size, type, normal, offset] of [
            [0, 2, gl.FLOAT, false, 0],
            [1, 2, gl.FLOAT, false, 8],
            [2, 4, gl.UNSIGNED_BYTE, true, 16],
            [3, 4, gl.UNSIGNED_BYTE, true, 20],
            [4, 4, gl.FLOAT, false, 24],
        ] as const) {
            gl.enableVertexAttribArray(at);
            gl.vertexAttribPointer(at, size, type, normal, STRIDE, offset);
        }
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    /** Answers whether a point of the drawing is river, from its mask. */
    private reader(mask: ImageBitmap): (x: number, y: number) => boolean {
        const canvas = document.createElement('canvas');
        const { width, height } = Object.assign(canvas, { width: mask.width, height: mask.height });
        const pen = canvas.getContext('2d', { willReadFrequently: true })!;
        pen.drawImage(mask, 0, 0);
        const { data } = pen.getImageData(0, 0, width, height);
        const { art } = this;
        const perPx = (width / art.width) * art.scale;
        return (x, y) => {
            const [i, j] = [Math.round((x - art.left) * perPx), Math.round((y - art.top) * perPx)];
            return i >= 0 && j >= 0 && i < width && j < height && data[(j * width + i) * 4] > 127;
        };
    }

    private program(vertex: string, fragment: string): Program {
        const { gl } = this;
        const program = gl.createProgram();
        for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
            const shader = gl.createShader(type);
            if (!shader) throw new Error('The drawing was dropped');
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            gl.attachShader(program, shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'A shader did not compile');
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'A program did not link');
        return { program, at: Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])) as Program['at'] };
    }

    /** Puts the pictures on the graphics card. Called again after the phone dropped the drawing. */
    async show(files: RoomFiles, badges: readonly Badge[]): Promise<void> {
        const { gl } = this;
        const most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
        const open = (blob: Blob) => createImageBitmap(blob, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
        const maybe = (blob: Blob | null) => (blob ? open(blob).catch(() => null) : null);
        const [background, things, glow, water, fountain, glass, sunDay, sunEvening, fire, flames, sheets] = await Promise.all([
            open(files.background),
            open(files.things),
            maybe(files.glow),
            maybe(files.water),
            maybe(files.fountain),
            maybe(files.indoors?.glass ?? null),
            maybe(files.indoors?.sunDay ?? null),
            maybe(files.indoors?.sunEvening ?? null),
            maybe(files.indoors?.fire ?? null),
            Promise.all(files.flames.map(async ({ name, blob }) => ({ name, picture: await maybe(blob) }))),
            Promise.all(files.sheets.map(async (one) => ({ ...one, picture: await open(one.blob) }))),
        ]);
        this.art = files.data.art;
        this.rects = { ...files.atlas.rects };
        this.badges = new Set(badges.map((one) => one.name));

        // The walking sprites, the badges and the flames go under the atlas' own pictures, in the same texture.
        const extra = [
            ...sheets.flatMap(({ pictures, picture }) => pictures.map((one) => ({ ...one, from: picture as ImageBitmap | HTMLCanvasElement }))),
            ...flames.flatMap(({ name, picture }) => (picture ? [{ name: flameName(name), x: 0, y: 0, width: picture.width, height: picture.height, foot: [picture.width / 2, picture.height] as [number, number], from: picture }] : [])),
            ...badges.map(({ name, picture }) => ({ name, x: 0, y: 0, width: picture.width, height: picture.height, foot: [picture.width / 2, picture.height] as [number, number], from: picture })),
        ].sort((a, b) => b.height - a.height);
        const places: Array<{ from: ImageBitmap | HTMLCanvasElement; fromX: number; fromY: number; width: number; height: number; x: number; y: number }> = [];
        let [x, y, shelf] = [0, 0, 0];
        for (const { name, foot, from, x: fromX, y: fromY, width, height } of extra) {
            if (x + width + AIR * 2 > things.width) [x, y, shelf] = [0, y + shelf, 0];
            places.push({ from, fromX, fromY, width, height, x: x + AIR, y: y + AIR });
            this.rects[name] = [x + AIR, things.height + y + AIR, width, height, foot[0], foot[1], 0.5];
            x += width + AIR * 2;
            shelf = Math.max(shelf, height + AIR * 2);
        }
        const more = document.createElement('canvas');
        more.width = things.width;
        more.height = Math.max(1, y + shelf);
        // Kept off the graphics card: there the browser holds on to every sheet drawn here, and each opening adds one.
        const pen = more.getContext('2d', { willReadFrequently: true })!;
        for (const { from, fromX, fromY, width, height, x: left, y: top } of places) pen.drawImage(from, fromX, fromY, width, height, left, top, width, height);
        this.atlasSize = { width: things.width, height: things.height + more.height };

        if (gl.isContextLost()) throw new Error('The drawing was dropped');
        const texture = (width: number, height: number, copies: boolean) => {
            const map = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, map);
            gl.texStorage2D(gl.TEXTURE_2D, copies ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1, gl.RGBA8, width, height);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, copies ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            return map;
        };
        const put = (top: number, picture: ImageBitmap | HTMLCanvasElement) => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, top, gl.RGBA, gl.UNSIGNED_BYTE, picture);
        const fits = background.width <= most && background.height <= most ? background : await createImageBitmap(background, { resizeWidth: Math.floor(background.width / 2), resizeHeight: Math.floor(background.height / 2), resizeQuality: 'high' });
        if (this.maps) for (const map of Object.values(this.maps)) gl.deleteTexture(map);
        const backgroundMap = texture(fits.width, fits.height, true);
        put(0, fits);
        gl.generateMipmap(gl.TEXTURE_2D);
        const thingsMap = texture(this.atlasSize.width, this.atlasSize.height, true);
        put(0, things);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        put(things.height, more);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        // One that did not come is black: no glow, and water that stands still.
        const small = (picture: ImageBitmap | null) => {
            const map = texture(picture?.width ?? 1, picture?.height ?? 1, false);
            if (picture) put(0, picture);
            else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
            return map;
        };
        this.maps = { background: backgroundMap, things: thingsMap, glow: small(glow), water: small(water), fountain: small(fountain), lamps: this.lamplight(files) };
        this.indoors?.show({ glass: small(glass), sunDay: small(sunDay), sunEvening: small(sunEvening), fire: small(fire) });
        if (gl.isContextLost()) throw new Error('The drawing was dropped');
        const river = water && this.reader(water);
        for (const picture of [background, fits, things, glow, water, fountain, glass, sunDay, sunEvening, fire, ...[...sheets, ...flames].map((one) => one.picture)]) picture?.close();

        this.things = placeThings(files.data.things, (name) => {
            const rect = this.rects[name];
            return rect ? { width: rect[2] * rect[6], height: rect[3] * rect[6], middle: files.atlas.middles[name] } : null;
        });
        this.order = new DrawOrder(this.things);
        this.shown = this.things.map(() => 1);
        this.onScreen = new Uint8Array(this.things.length);
        this.chimneys = files.data.chimneys;
        const { lights, mist, steam = [], lanterns = [] } = files.data;
        this.pools?.dispose();
        this.pools = lights && !this.indoors ? new LightPools(gl, this.art, lights) : null;
        this.fire = files.data.fire ?? null;
        this.lanterns = lanterns;
        this.mist = mist ?? null;
        this.fireflies = files.data.fireflies ?? null;
        this.steams = steam.map((one) => ({ steam: one, from: this.things.findLastIndex(({ x, foot, width, height }) => Math.abs(x - one.x) < width / 2 && one.y < foot && one.y > foot - height) }));
        this.swings.clear();
        this.flow = files.data.flow ? FLOWS[files.data.flow] : [0, 0];
        // Where the Room names its lights, what shines in its water is among those.
        this.streaks = river && !this.pools
            ? this.things.flatMap((thing) => {
                  const { x, y } = toPoint(thing);
                  return (thing.lights ?? []).flatMap((light) => streakOf({ x: x + light.x, y }, river) ?? []);
              })
            : [];
        // Indoors, and wherever the Room names its lights, every flame is among those.
        this.lamps = (this.indoors || this.pools ? [] : this.things).flatMap((thing) =>
            // From the front of its footprint, however its picture lies on it.
            (thing.lights ?? []).map((light, i, all) => ({
                x: toPoint(thing).x + light.x,
                y: toPoint(thing).y + (thing.w + thing.h) * 2.5 - light.y,
                size: thing.picture === 'brazier' ? 26 : thing.picture === 'questbig' ? 15 : 20,
                footX: toPoint(thing).x,
                footY: toPoint(thing).y,
                // Once a lamp, however many lanterns it has.
                pool: i === all.length - 1 && thing.picture !== LAMPLIGHT.of,
                seed: thing.col + i,
            })),
        );
    }

    /** The light of the village's lamps on the ground, added up once. */
    private lamplight({ data }: RoomFiles): WebGLTexture {
        const { gl } = this;
        const lamps = data.indoors ? [] : data.things.filter((thing) => thing.picture === LAMPLIGHT.of);
        const map = lamps.length > 0 ? poolMap(data.art, LAMPLIGHT_STEP) : { width: 1, height: 1, step: 1, light: new Float32Array(4) };
        this.lampSize = lamps.length > 0 ? [map.width * map.step, map.height * map.step] : null;
        const { across, down, colour } = LAMPLIGHT;
        fillPools(map, data.art, lamps.map((thing) => ({ x: toPoint(thing).x + (thing.lights?.[0]?.x ?? 0), y: toPoint(thing).y - 4, across, down, colour, burns: { day: 1, evening: 1, night: 1 } })), onlyLook('night'));
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, map.width, map.height);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, map.width, map.height, gl.RGBA, gl.FLOAT, map.light);
        for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
        return texture;
    }

    /** One picture. Lying, it is the shadow a low sun throws of it. */
    private piece(name: string, x: number, y: number, colour: Colour, alpha: number, kind: { flat?: boolean; lit?: boolean; adds?: boolean; sharp?: boolean; mirrored?: boolean; lying?: boolean; screen?: boolean; sway?: number; width?: number; height?: number; life?: number; moment?: number }): void {
        const rect = this.rects[name];
        if (!rect || this.count >= MOST_PIECES) return;
        const [left, top, width, height, footX, footY, scale] = rect;
        // Placed by its foot, or by its middle when a size is given.
        const across = kind.width ? kind.width / width : scale;
        const down = kind.height ? kind.height / height : scale;
        const [midX, midY] = kind.width ? [width / 2, height / 2] : [footX, footY];
        const air = kind.width ? EDGE : AIR;
        const { floats, whole } = this;
        const side = kind.mirrored ? -across : across;
        const life = kind.life ?? LIFE.none;
        const moment = kind.moment ?? 0;
        // Made by the shader, from the middle out.
        const middle = life >= LIFE.smoke && life !== LIFE.flame;
        const tint = colour[0] | (colour[1] << 8) | (colour[2] << 16) | (Math.round(Math.min(1, Math.max(0, alpha)) * 255) << 24);
        const how = (kind.flat ? 0xff : 0) | (kind.lit ? 0xff00 : 0) | (kind.adds ? 0xff0000 : 0) | (kind.sharp ? 0xff000000 : 0);
        let at = this.count * STRIDE;
        this.screens[this.count] = kind.screen ? 1 : 0;
        for (let corner = 0; corner < 4; corner++) {
            const u = corner & 1 ? width + air : -air;
            const v = corner >> 1 ? height + air : -air;
            let px = (u - midX) * side;
            let py = (v - midY) * down;
            if (kind.lying) {
                px -= 0.74 * py;
                py *= -0.17;
            }
            // It hangs from the top edge of its picture.
            if (kind.sway) px += (kind.sway * v) / height;
            floats[at] = x + px;
            floats[at + 1] = y + py;
            floats[at + 2] = (left + u) / this.atlasSize.width;
            floats[at + 3] = (top + v) / this.atlasSize.height;
            whole[at + 4] = tint;
            whole[at + 5] = how;
            floats[at + 6] = life;
            floats[at + 7] = moment;
            floats[at + 8] = middle ? (u / width) * 2 - 1 : u / width;
            floats[at + 9] = middle ? (v / height) * 2 - 1 : v / height;
            at += STRIDE / 4;
        }
        this.count++;
    }

    draw(town: Town, scene: Scene): void {
        const { gl, maps, indoors, outdoors } = this;
        if (!maps || gl.isContextLost()) return;
        const { light, time, still, without } = scene;
        const left = scene.x - scene.width / 2;
        const top = scene.y - scene.height / 2;
        const seen = (x: number, y: number, far: number) => x > left - far && x < left + scene.width + far && y > top - 60 && y < top + scene.height + far * 1.6;
        const moving = !still && !indoors && !without.has('sway');
        this.count = 0;

        // One sun: everybody's shadow falls the same way, and none in the shadow of a house.
        const has = (name: string) => name in this.rects;
        // On the water, so under the boats and whoever stands before it.
        if (light.lamps >= 0.02 && !without.has('streaks')) {
            for (const { x, near, far } of this.streaks) {
                const middle = (near + far) / 2;
                if (!seen(x, middle, 60)) continue;
                const seed = 1 + Math.abs(x % 7);
                this.piece('dot', x, middle, PLAIN, Math.min(1, light.lamps * 2.2), { width: STREAK_WIDTH, height: Math.abs(far - near), life: LIFE.streak, moment: far < near ? -seed : seed });
            }
        }

        const look = scene.look;
        const moves = still ? 0 : time;
        if (this.mist) {
            for (const { x, y, width, height, alpha } of banksNow(this.mist, look, moves)) {
                if (seen(x, y, width / 2)) this.piece('dot', x, y, bytesOf(this.mist.colour), alpha, { width, height, life: LIFE.veil, moment: 1 });
            }
        }
        const burn = (one: PaintedFlame, life: number) => {
            const burns = blend(look, (name) => one.burns[name]);
            if (burns > 0 && seen(one.x, one.y + one.height / 2, Math.max(one.width, one.height))) this.piece(flameName(one.picture), one.x, one.y, PLAIN, burns, { adds: true, screen: true, width: one.width, height: one.height, life });
        };
        for (const lantern of this.lanterns) if (lantern.on === undefined) burn(lantern, LIFE.none);
        if (this.fire) burn(this.fire, LIFE.flame);
        const rise = (from: number) => {
            for (const { steam } of this.steams.filter((one) => one.from === from)) {
                for (const { x, y, width, height, alpha } of puffsNow(steam, look, moves)) if (seen(x, y, width / 2)) this.piece('dot', x, y, bytesOf(steam.colour), alpha, { width, height, life: LIFE.veil });
            }
        };

        const everyone = town.everyone
            .map((who) => {
                const { x, y } = toPoint(who.at);
                return { who, x, y: y - who.lift };
            })
            .filter(({ x, y }) => seen(x, y, 80))
            .map((one) => ({ ...one, ...pictureOf(one.who, has), shade: town.ground.inShade(one.who.at) }));
        const shadow = 0.36 * Math.max(0.25, light.sun);
        for (const { who, x, y, name, mirrored, shade } of indoors ? [] : everyone) {
            if (!shade && !this.badges.has(name)) this.piece(name, x, y, SHADOW, shadow * who.shown, { flat: true, lit: true, mirrored, lying: true });
            this.piece('disc', x, y, SHADOW, shadow * who.shown, { flat: true, lit: true, width: 22, height: 10 });
        }

        const ease = still ? 1 : Math.min(1, scene.passed * 8);
        this.things.forEach((thing, i) => {
            this.onScreen[i] = seen(thing.x, thing.foot, Math.max(thing.width, thing.height)) ? 1 : 0;
        });
        for (const place of this.order.of(everyone.map((one) => one.who.at), this.onScreen)) {
            const lit = indoors ? PLAIN : LIT;
            if (place >= this.things.length) {
                const { who, x, y, name, mirrored, shade } = everyone[place - this.things.length];
                // The owner is found at a glance, in the blur as well.
                this.piece(name, x, y, this.badges.has(name) ? PLAIN : shade ? DIM : lit, who.shown, { lit: true, mirrored, sharp: who === town.owner, life: this.pools ? LIFE.person : LIFE.none });
                continue;
            }
            const thing = this.things[place];
            this.shown[place] += ((hides(thing, town.owner.at) ? 0.55 : 1) - this.shown[place]) * ease;
            const shade = !thing.tall && town.ground.inShade(thing);
            const leafy = LEAFY.has(thing.picture);
            const push = leafy && moving ? gust(thing.x, thing.foot, time) : 0;
            const life = leafy ? LIFE.leaves + Math.min(0.9, push / 2) : thing.picture === 'fountain' ? LIFE.fountain : LIFE.none;
            this.piece(thing.picture, thing.x, thing.foot, shade ? DIM : lit, this.shown[place], { lit: true, mirrored: thing.mirrored, life, moment: leafy && moving ? lean(thing.x, thing.foot, time, push) : 0, sway: still ? 0 : this.swing(place, town, scene) });
            for (const lantern of this.lanterns) if (lantern.on === thing.index) burn(lantern, LIFE.none);
            rise(place);
        }

        rise(-1);

        // Smoke over the roofs, the oldest puff first. With reduced motion one plume stands.
        const smokeTime = still ? 0 : time / SMOKE.seconds;
        this.chimneys.forEach((chimney, i) => {
            if (!seen(chimney.x, chimney.y, SMOKE.rise + 20)) return;
            const ages = Array.from({ length: SMOKE.puffs }, (_, k) => ({ k, age: (smokeTime + k / SMOKE.puffs + i * 0.37) % 1 })).filter(({ k }) => !without.has('puffs') || k % 2 === 0);
            const push = moving ? gust(chimney.x, chimney.y, time) : 0;
            for (const { k, age } of ages.sort((a, b) => b.age - a.age)) {
                const size = (6 + 12 * age) * 2;
                const alpha = 0.95 * Math.min(1, age * 8) * (1 - age) ** 0.6;
                this.piece('dot', chimney.x + SMOKE.drift * age * age + 3 * Math.sin(age * 7 + k) + push * 52 * age, chimney.y - 5 - SMOKE.rise * age * (1 - 0.2 * push), PLAIN, alpha, { lit: true, width: size, height: size, life: LIFE.smoke, moment: k * 2 });
            }
        });

        if (light.lamps >= 0.02) {
            for (const lamp of this.lamps) {
                if (!seen(lamp.x, lamp.y, 160)) continue;
                const flicker = moving ? 0.94 + 0.06 * Math.sin(time * 1.6 + lamp.seed) : 1;
                this.piece('halo', lamp.x, lamp.y, PLAIN, light.lamps * 0.85 * flicker, { adds: true, width: lamp.size * 3, height: lamp.size * 3 });
                if (lamp.pool) this.piece('halo', lamp.footX, lamp.footY, PLAIN, light.lamps * 0.34 * flicker, { adds: true, width: 240, height: 120 });
            }
        }
        if (this.fireflies) {
            const { colour, size, halo } = this.fireflies;
            for (const { x, y, shine } of fliesNow(this.fireflies, look, still ? FLIES_STAND_AT : time)) {
                if (!seen(x, y, halo)) continue;
                for (const [wide, much] of [[halo, FLY.halo], [size * FLY.dot, FLY.dot]]) this.piece('dot', x, y, bytesOf(colour), 1, { adds: true, width: wide, height: wide, life: LIFE.firefly, moment: shine * much });
            }
        }
        for (const spark of scene.sparks) this.dot(spark.x, spark.y, 2.4, 2.4, spark.colour, spark.left, {});
        if (!still && !indoors && !without.has('motes')) {
            for (const mote of this.motes) {
                const x = left + ((((mote.x * scene.width + time * 7 * mote.size + Math.sin(time * 0.6 + mote.phase) * 12) % scene.width) + scene.width) % scene.width);
                const y = top + ((((mote.y * scene.height - time * 4 * mote.size) % scene.height) + scene.height) % scene.height);
                this.dot(x, y, 1.5 * mote.size, 1.5 * mote.size, light.sun > 0.3 ? [255, 223, 158] : [188, 208, 255], (0.25 + 0.25 * Math.sin(time * 1.1 + mote.phase)) * (0.35 + light.sun * 0.65), {});
            }
        }
        if (scene.ring) {
            const { x, y } = toPoint(scene.ring.at);
            const wide = (16 - scene.ring.left * 9) * 2;
            this.piece('ring', x, y, [255, 236, 190], scene.ring.left * 1.6, { width: wide, height: wide / 2 });
        }

        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        const drawBackground = () => {
            gl.disable(gl.BLEND);
            gl.bindVertexArray(this.nothing);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        };
        const drawPieces = () => {
            gl.enable(gl.BLEND);
            gl.bindVertexArray(this.array);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, this.bytes.byteLength, gl.STREAM_DRAW);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.floats, 0, this.count * STRIDE);
            // In one call, but where light is laid over between two things.
            for (let from = 0, to = 0; from < this.count; from = to) {
                const screen = this.screens[from];
                while (to < this.count && this.screens[to] === screen) to++;
                gl.blendFunc(gl.ONE, screen ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA);
                gl.drawElements(gl.TRIANGLES, (to - from) * 6, gl.UNSIGNED_SHORT, from * 12);
            }
        };
        indoors?.draw({ look: scene.look, time, still, view: [left, top, scene.width, scene.height] }, maps.background, maps.things, drawBackground, drawPieces);
        if (!outdoors) return;
        const glow = Math.min(1, light.glow * (moving ? 0.96 + 0.04 * Math.sin(time * 1.4) : 1));
        // A blur of 3.2 px of the page, as the prototype's: which smaller copy is as soft as that.
        const perPixel = (scene.width * this.art.scale) / this.canvas.clientWidth;
        const level = Math.max(0, Math.log2((3.2 * perPixel) / 0.707));
        gl.activeTexture(gl.TEXTURE4);
        this.pools?.fill(look);
        const use = ({ program, at }: Program, map: WebGLTexture, mask: WebGLTexture, flows: boolean) => {
            gl.useProgram(program);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, map);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, maps.glow);
            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_2D, mask);
            gl.uniform1i(at.uMap, 0);
            gl.uniform1i(at.uGlowMap, 1);
            gl.uniform1i(at.uMask, 2);
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, maps.water);
            gl.uniform1i(at.uRiver, 3);
            gl.activeTexture(gl.TEXTURE4);
            gl.bindTexture(gl.TEXTURE_2D, this.pools?.pool.texture ?? maps.lamps);
            gl.uniform1i(at.uLampMap, 4);
            gl.uniform2f(at.uLampSize, ...(this.pools?.pool.size ?? this.lampSize ?? [1, 1]));
            gl.activeTexture(gl.TEXTURE5);
            gl.bindTexture(gl.TEXTURE_2D, this.pools?.halo.texture ?? maps.lamps);
            gl.uniform1i(at.uHaloMap, 5);
            gl.uniform2f(at.uHaloSize, ...(this.pools?.halo.size ?? [1, 1]));
            gl.uniform1f(at.uHalos, this.pools ? 1 : 0);
            gl.uniform1f(at.uBreath, this.pools && !still ? 1 : 0);
            gl.uniform1f(at.uLamps, this.pools ? 1 : this.lampSize ? light.lamps * (moving ? 0.97 + 0.03 * Math.sin(time * 1.6) : 1) : 0);
            // Begins again every hour: a phone's sums get coarse far from 0.
            gl.uniform1f(at.uTime, time % 3600);
            gl.uniform1f(at.uFlow, still || !flows ? 0 : 1);
            gl.uniform1f(at.uGlints, without.has('glints') ? 0 : 1);
            gl.uniform1f(at.uTremble, still || without.has('tremble') ? 0 : 1);
            gl.uniform1f(at.uScale, this.art.scale);
            gl.uniform2f(at.uStream, ...this.flow);
            gl.uniform4f(at.uView, left, top, scene.width, scene.height);
            gl.uniform4f(at.uArt, this.art.left, this.art.top, this.art.width / this.art.scale, this.art.height / this.art.scale);
            gl.uniform2f(at.uSize, scene.width, scene.height);
            gl.uniform3f(at.uColour, ...light.colour);
            gl.uniform1f(at.uGlow, glow);
            gl.uniform1f(at.uSun, light.sun);
            gl.uniform1f(at.uRays, without.has('rays') ? 0 : 1);
            gl.uniform1f(at.uBlurLevel, level);
            gl.uniform1f(at.uBlur, without.has('blur') ? 0 : 1);
        };
        use(outdoors.background, maps.background, maps.water, this.flow.some((one) => one !== 0));
        drawBackground();
        use(outdoors.pieces, maps.things, maps.fountain, true);
        drawPieces();
    }

    /** How far the lowest edge of a thing is to the side, in px of the drawing: 0 for one that does not hang. */
    private swing(place: number, town: Town, { time, passed }: Scene): number {
        const { sways, use } = this.things[place];
        if (!sways) return 0;
        const used = use ? (town.used.get(use) ?? 0) : 0;
        const before = this.swings.get(place) ?? { left: 0, felt: 0, used };
        const now = swingOn(before, sways, passed, used !== before.used);
        this.swings.set(place, { ...now, used });
        return swayNow(sways, now, time);
    }

    private dot(x: number, y: number, width: number, height: number, colour: Colour, alpha: number, kind: { lit?: boolean; adds?: boolean }): void {
        this.piece('dot', x, y, colour, alpha, { ...kind, width, height });
    }

    /** The thing whose picture is under a point of the drawing, the one in front first. */
    thingAt(x: number, y: number): PlacedThing | null {
        for (let i = this.things.length - 1; i >= 0; i--) {
            const thing = this.things[i];
            if (thing.use && Math.abs(thing.x - x) < thing.width * 0.4 && y < thing.foot && y > thing.foot - thing.height) return thing;
        }
        return null;
    }

    dispose(): void {
        const { gl } = this;
        if (this.maps) for (const map of Object.values(this.maps)) gl.deleteTexture(map);
        this.maps = null;
        gl.deleteBuffer(this.buffer);
        this.indoors?.dispose();
        this.pools?.dispose();
        this.pools = null;
        for (const { program } of Object.values(this.outdoors ?? {})) gl.deleteProgram(program);
    }
}

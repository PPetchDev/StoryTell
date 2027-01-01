import { blend, Look, lookNow, PaintedIndoors } from '@/lib/painted-indoors';
import { PaintedArt, TILE_X, TILE_Y } from '@/lib/painted-room';
import { MOST_WALLS, MOST_WEED, PaintedUnderwater } from '@/lib/painted-underwater';
import { BREATH, LightPools } from './pools';

// The light of a painted Room indoors (.scratch/painted-rooms/spec.md, "Indoors"), in the painter's own two draw calls: no
// sky, no wind and no lens. Window glass and its patch of sun are pictures; the lamps, candles and hearth are added up into
// two small maps when the light changes (pools.ts).

const LIGHT = `
uniform vec4 uArt;
uniform vec3 uColour;
uniform vec2 uSun;
uniform sampler2D uSunDay;
uniform sampler2D uSunEvening;
uniform sampler2D uPool;
uniform vec2 uPoolSize;
uniform sampler2D uHalo;
uniform vec2 uHaloSize;
uniform float uTime;
uniform float uFlicker;
${BREATH}
vec3 sunAt(vec2 at) {
    vec3 sun = vec3(0.0);
    if (uSun.x > 0.0) sun += texture(uSunDay, at).rgb * uSun.x;
    if (uSun.y > 0.0) sun += texture(uSunEvening, at).rgb * uSun.y;
    return sun;
}
vec3 poolAt(vec2 world) {
    return texture(uPool, (world - uArt.xy) / uPoolSize).rgb * (1.0 + 0.05 * uFlicker * breath(world, 1.0));
}
vec3 haloAt(vec2 world) {
    return texture(uHalo, (world - uArt.xy) / uHaloSize).rgb * (1.0 + 0.16 * uFlicker * breath(world * 5.0, 1.7));
}
vec3 soften(vec3 light) {
    return clamp(mix(light, 0.9 + (light - 0.9) * 0.35, step(0.9, light)), 0.0, 1.0);
}`;

/** Somebody's drawing just after another of theirs: where that one lies on the map from here, and how much of it is still there. */
export const PAST = `
flat in vec3 vPast;
/** Only what hardly differs goes over softly. An arm somewhere else is there at once: half of both would be two arms. */
vec4 past(vec4 paint, vec4 before) {
    vec4 far = abs(paint - before);
    return mix(paint, before, vPast.z * (1.0 - smoothstep(0.08, 0.25, max(max(far.r, far.g), max(far.b, far.a)))));
}`;

/** Light through water, on the floor only: what is painted there is brighter by this. A spot of the floor is in tiles. */
const RIPPLES = `
/** Its colour by how strong it is, and how far on the pattern is, in radians. */
uniform vec3 uRipples;
uniform float uWave;
/** How far the floor goes, in tiles; the walls that stand on it, and how high they are in tiles of the way to the eye. */
uniform vec2 uFloor;
uniform vec4 uParting[${MOST_WALLS}];
uniform float uHigh;
vec3 ripples(vec2 world) {
    vec2 tile = vec2(world.x / ${TILE_X}.0 + world.y / ${TILE_Y}.0, world.y / ${TILE_Y}.0 - world.x / ${TILE_X}.0) * 0.5;
    vec2 edge = min(tile, uFloor - tile);
    float there = smoothstep(0.0, 0.25, min(edge.x, edge.y));
    if (there <= 0.0) return vec3(0.0);
    // From the floor towards the eye: whatever wall that line goes through is what shows here.
    for (int i = 0; i < ${MOST_WALLS}; i++) {
        vec2 from = uParting[i].xy - tile;
        vec2 to = uParting[i].zw - tile;
        if (min(min(to.x, to.y), uHigh) > max(max(from.x, from.y), 0.0)) return vec3(0.0);
    }
    float wave = sin(tile.x * 1.9 + 1.3 * sin(tile.y * 0.9 + uWave) + uWave) + sin(tile.y * 2.1 + 1.2 * sin(tile.x * 1.1 - uWave) - uWave) + sin((tile.x + tile.y) * 1.3 + 1.1 * sin((tile.x - tile.y) * 0.8 + 2.0 * uWave));
    float line = max(0.0, 1.0 - abs(wave) * 1.5);
    return uRipples * line * line * there;
}`;

/** How a plant under water lives, in `aLife`: the painter's other numbers are not looked at indoors. */
export const WEED = 8;

export const INDOOR_BACKGROUND = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uMap;
uniform sampler2D uGlassMap;
uniform sampler2D uFireMap;
uniform vec3 uGlass;
uniform vec3 uGlimmer;
/** Its left, top, width and height in px of the drawing, and how much it burns. */
uniform vec4 uFire;
uniform float uBurns;
${LIGHT}
${RIPPLES}
in vec2 vWorld;
in vec2 vAt;
out vec4 colour;
void main() {
    vec2 at = (vWorld - uArt.xy) / uArt.zw;
    // The picture ends in the dark around the room; a tall screen shows more of that than was painted.
    vec2 edge = min(at, 1.0 - at);
    float painted = smoothstep(0.0, 0.012, min(edge.x, edge.y));
    vec3 dark = textureLod(uMap, vec2(0.02), 4.0).rgb;
    vec3 paint = texture(uMap, at, -0.6).rgb;
    // What is all but that dark is it: a packed picture has faint squares there, which a large screen shows.
    paint = mix(dark, paint, painted * smoothstep(0.02, 0.06, distance(paint, dark)));
    vec3 light = paint * uColour;
    if (painted > 0.0) {
        light += (sunAt(at) * (paint + 0.1) + paint * poolAt(vWorld)) * painted;
        float glass = texture(uGlassMap, at).r * painted;
        light = mix(light, paint * (paint.r > 0.72 && paint.g > 0.45 ? uGlimmer : uGlass), glass);
        light += haloAt(vWorld) * painted;
        if (uHigh > 0.0) light *= 1.0 + ripples(vWorld) * painted;
    }
    vec2 fire = (vWorld - uFire.xy) / max(uFire.zw, vec2(0.001));
    if (uBurns > 0.0 && fire.x > 0.0 && fire.x < 1.0 && fire.y > 0.0 && fire.y < 1.0) {
        // The tongues sway and stretch, the logs under them do not.
        float up = 1.0 - fire.y;
        vec2 tongue = fire + uFlicker * up * vec2(0.05 * sin(up * 8.0 - uTime * 7.0) + 0.03 * sin(up * 15.0 - uTime * 11.0 + fire.x * 9.0), 0.07 * sin(uTime * 5.3 + fire.x * 11.0));
        vec3 flame = texture(uFireMap, tongue).rgb * uBurns * (1.0 + 0.08 * uFlicker * breath(vWorld, 2.0));
        light = 1.0 - (1.0 - clamp(light, 0.0, 1.0)) * (1.0 - min(flame, vec3(1.0)));
    }
    colour = vec4(soften(light), 1.0);
}`;

export const INDOOR_PIECE = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uMap;
${LIGHT}
in vec2 vWorld;
in vec2 vMap;
in vec4 vColour;
flat in vec4 vKind;
flat in vec2 vLife;
in vec2 vIn;
/** How far the tip of a plant goes, in px of the drawing, and its seconds. */
uniform vec2 uWeed;
out vec4 colour;
${PAST}
/** The water goes up through it: the tip follows the stem, and the foot stands. */
float weed() {
    float up = clamp((0.84 - vIn.y) / 0.84, 0.0, 1.0);
    float turn = 6.2832 * (uTime / uWeed.y - vLife.y);
    return uWeed.x * pow(up, 1.4) * (0.72 * sin(turn - up * 1.9) + 0.28 * sin(turn * 0.43 - up * 3.1));
}
void main() {
    vec2 at = vMap;
    // By px of the drawing to the right, whichever way its picture lies.
    if (vLife.x > ${WEED}.0 - 0.5) at.x -= weed() * dFdx(vMap.x) / dFdx(vWorld.x);
    vec4 paint = texture(uMap, at, -0.6);
    if (vPast.z > 0.0) paint = past(paint, texture(uMap, vMap + vPast.xy, -0.6));
    float alpha = paint.a * vColour.a;
    vec3 rgb = mix(paint.rgb, vec3(paint.a), vKind.x) * vColour.rgb;
    if (vKind.y > 0.5 && paint.a > 0.0) {
        vec3 own = rgb / paint.a;
        rgb = soften(own * (uColour + sunAt((vWorld - uArt.xy) / uArt.zw) * 0.6 + poolAt(vWorld)) + haloAt(vWorld)) * paint.a;
    }
    colour = vec4(rgb * vColour.a, alpha);
}`;

const UNIFORMS = ['uView', 'uMap', 'uArt', 'uColour', 'uSun', 'uSunDay', 'uSunEvening', 'uPool', 'uPoolSize', 'uHalo', 'uHaloSize', 'uTime', 'uFlicker', 'uGlassMap', 'uGlass', 'uGlimmer', 'uFireMap', 'uFire', 'uBurns', 'uRipples', 'uWave', 'uFloor', 'uParting', 'uHigh', 'uWeed'] as const;
type Name = (typeof UNIFORMS)[number];

/** The pictures of a Room indoors, by what they are for. */
export interface IndoorPictures<T> {
    glass: T;
    sunDay: T;
    sunEvening: T;
    fire: T;
}

export class IndoorLight {
    private readonly programs: Array<{ program: WebGLProgram; at: Record<Name, WebGLUniformLocation | null> }>;
    private maps: IndoorPictures<WebGLTexture> | null = null;
    private pools: LightPools | null = null;

    /** `background` and `pieces` are the two programs above, on the painter's own corners. */
    constructor(
        private readonly gl: WebGL2RenderingContext,
        private readonly indoors: PaintedIndoors,
        private readonly art: PaintedArt,
        private readonly underwater: PaintedUnderwater | undefined,
        background: WebGLProgram,
        pieces: WebGLProgram,
    ) {
        this.programs = [background, pieces].map((program) => ({ program, at: Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<Name, WebGLUniformLocation | null> }));
    }

    show(maps: IndoorPictures<WebGLTexture>): void {
        const { gl, art, indoors } = this;
        this.free();
        this.maps = maps;
        this.pools = new LightPools(gl, art, indoors.lights);
    }

    /** Draws the room, then what stands in it, by the two calls given. */
    draw(scene: { look: Look; time: number; still: boolean; view: [number, number, number, number] }, background: WebGLTexture, things: WebGLTexture, drawBackground: () => void, drawPieces: () => void): void {
        const { gl, art, indoors, maps, pools } = this;
        if (!maps || !pools) return;
        gl.activeTexture(gl.TEXTURE0);
        pools.fill(scene.look);
        const now = lookNow(indoors, scene.look);
        const fire = indoors.fire ?? { x: 0, y: 0, width: 0, height: 0 };
        [background, things].forEach((own, i) => {
            const { program, at } = this.programs[i];
            gl.useProgram(program);
            const textures: Array<[Name, WebGLTexture]> = [['uMap', own], ['uSunDay', maps.sunDay], ['uSunEvening', maps.sunEvening], ['uPool', pools.pool.texture], ['uHalo', pools.halo.texture], ['uGlassMap', maps.glass], ['uFireMap', maps.fire]];
            textures.forEach(([name, texture], unit) => {
                gl.activeTexture(gl.TEXTURE0 + unit);
                gl.bindTexture(gl.TEXTURE_2D, texture);
                gl.uniform1i(at[name], unit);
            });
            gl.uniform4f(at.uView, ...scene.view);
            gl.uniform4f(at.uArt, art.left, art.top, art.width / art.scale, art.height / art.scale);
            gl.uniform2f(at.uPoolSize, ...pools.pool.size);
            gl.uniform2f(at.uHaloSize, ...pools.halo.size);
            gl.uniform3f(at.uColour, ...now.colour);
            gl.uniform3f(at.uGlass, ...now.glass);
            gl.uniform3f(at.uGlimmer, ...now.glimmer);
            gl.uniform2f(at.uSun, now.sun.day, now.sun.evening);
            gl.uniform4f(at.uFire, fire.x - fire.width / 2, fire.y - fire.height / 2, fire.width, fire.height);
            gl.uniform1f(at.uBurns, now.fire);
            // Begins again every hour: a phone's sums get coarse far from 0.
            gl.uniform1f(at.uTime, scene.time % 3600);
            gl.uniform1f(at.uFlicker, scene.still ? 0 : 1);
            this.water(at, scene);
            (i === 0 ? drawBackground : drawPieces)();
        });
    }

    /** With reduced motion the light is as it was painted, and the weed stands. */
    private water(at: Record<Name, WebGLUniformLocation | null>, { look, time, still }: { look: Look; time: number; still: boolean }): void {
        const { gl, indoors } = this;
        const { ripples, weed } = this.underwater ?? {};
        gl.uniform2f(at.uWeed, weed && !still ? Math.min(MOST_WEED, weed.most) : 0, weed?.seconds ?? 1);
        gl.uniform1f(at.uHigh, ripples && !still ? indoors.walls.height / (2 * TILE_Y) : 0);
        if (!ripples) return;
        const strong = blend(look, (name) => ripples.strength[name]);
        const [red, green, blue] = ripples.colour;
        gl.uniform3f(at.uRipples, red * strong, green * strong, blue * strong);
        gl.uniform1f(at.uWave, 2 * Math.PI * ((time / ripples.seconds) % 1));
        gl.uniform2f(at.uFloor, indoors.walls.cols, indoors.walls.rows);
        // One that is not there is so far off that nothing lies behind it.
        const walls = Array.from({ length: MOST_WALLS }, (_, k) => ripples.walls?.[k]);
        gl.uniform4fv(at.uParting, walls.flatMap((one) => (one ? [one.fromCol, one.fromRow, one.toCol, one.toRow] : [-9, -9, -9, -9])));
    }

    private free(): void {
        this.pools?.dispose();
        if (this.maps) for (const map of Object.values(this.maps)) this.gl.deleteTexture(map);
        this.pools = null;
        this.maps = null;
    }

    dispose(): void {
        this.free();
        for (const { program } of this.programs) this.gl.deleteProgram(program);
    }
}

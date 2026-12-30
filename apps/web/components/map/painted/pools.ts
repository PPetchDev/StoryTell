import { fillPools, Look, PaintedPool, PoolMap, poolMap } from '@/lib/painted-indoors';
import { PaintedArt } from '@/lib/painted-room';

// The lamps, candles and hearths of a painted Room (.scratch/painted-rooms/spec.md, "Indoors", steps 3 and 5), added up into
// two small maps when the light changes: seventy flames then cost no more a frame than one.

/** How fine the maps are, in px of the drawing: a pool of light is soft, the shine round a flame is 20 px. */
const POOL_STEP = 6;
const HALO_STEP = 2;

/** For a shader with `uTime`. */
export const BREATH = `
/** The flames breathe, each a little out of step with those further off. */
float breath(vec2 world, float fast) {
    return sin(uTime * 1.9 * fast + world.x * 0.013 + world.y * 0.017) * 0.6 + sin(uTime * 4.7 * fast - world.x * 0.011 + world.y * 0.007) * 0.4;
}`;

export interface LightMap {
    texture: WebGLTexture;
    /** What it covers, in px of the drawing. */
    size: readonly [number, number];
}

export class LightPools {
    /** Light on what is drawn there, and the shine in the air. */
    readonly pool: LightMap;
    readonly halo: LightMap;
    private readonly parts: Array<{ map: PoolMap; texture: WebGLTexture; lights: PaintedPool[] }>;
    private filledFor: Look | null = null;

    constructor(
        private readonly gl: WebGL2RenderingContext,
        private readonly art: PaintedArt,
        lights: readonly PaintedPool[],
    ) {
        this.parts = [POOL_STEP, HALO_STEP].map((step) => {
            const map = poolMap(art, step);
            const texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, texture);
            // More light than 1 is usual beside a lamp.
            gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, map.width, map.height);
            for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
            return { map, texture, lights: lights.filter((one) => (one.halo ?? false) === (step === HALO_STEP)) };
        });
        [this.pool, this.halo] = this.parts.map(({ map, texture }) => ({ texture, size: [map.width * map.step, map.height * map.step] as const }));
    }

    /** Uses the texture unit that is active. */
    fill(look: Look): void {
        const before = this.filledFor;
        if (before && before.day === look.day && before.evening === look.evening && before.night === look.night) return;
        this.filledFor = look;
        const { gl } = this;
        for (const { map, texture, lights } of this.parts) {
            fillPools(map, this.art, lights, look);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, map.width, map.height, gl.RGBA, gl.FLOAT, map.light);
        }
    }

    dispose(): void {
        for (const { texture } of this.parts) this.gl.deleteTexture(texture);
    }
}

/**
 * A stand-in for the matting model: the middle half of its square, each way, is figure.
 * Loaded by the cut-out's own process as a file, so it holds only syntax Node runs as it is.
 */
export default async function middle(_input: Float32Array, side: number): Promise<Float32Array> {
    const out = new Float32Array(side * side);
    for (let y = side / 4; y < (side * 3) / 4; y++) out.fill(1, y * side + side / 4, y * side + (side * 3) / 4);
    return out;
}

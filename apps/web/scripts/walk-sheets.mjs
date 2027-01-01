// Lays the owner's walking pictures on one sheet, for a painted Room (lib/walk-sheet.ts). Run it when one of them
// changed, with the folder of the drawn originals, which stay out of the repo:
//   node apps/web/scripts/walk-sheets.mjs "<Storytell Characters>/The Silver Fox of the Hushwood/pixel"
//
// The pictures of public/room/owner stay as they are: a grid Room draws them one by one, four ways. A painted Room has
// eight, which come from the originals. A Character's picture for a painted Room is made outside (lib/painted-people.ts).
// A sheet is lossless, so nothing changes to the eye, and it is a quarter of the size of its pictures or less.
// /room/ is kept by a browser for a year: a changed sheet needs the next number, here and in lib/walk-sheet.ts.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SHEET = 'walk-sheet-2.webp';
const room = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'room');
const originals = process.argv[2];
if (!originals) throw new Error('Which folder has the originals? See the top of this file.');
/** First the standing picture, then the 8 steps. */
const STEPS = [0, 1, 2, 3, 4, 5, 6, 7];

/** `rows` holds a file for each place on the sheet, or null for an empty one. */
async function sheet(folder, cell, rows) {
    const pictures = rows.flatMap((files, row) => files.flatMap((input, column) => (input ? [{ input, left: column * cell, top: row * cell }] : [])));
    const out = path.join(folder, SHEET);
    await sharp({ create: { width: cell * (STEPS.length + 1), height: cell * rows.length, channels: 4, background: '#0000' } })
        .composite(pictures)
        .webp({ lossless: true, effort: 6 })
        .toFile(out);
    console.log(`${path.relative(room, out)}: ${pictures.length} pictures, ${(await sharp(out).metadata()).width} px wide`);
}

// West, north-west and the south-west steps are the others mirrored; standing south-west is a picture of its own, in the
// place that east leaves free: it has 6 steps.
const drawn = path.join(originals, 'Owner_iso_8dir_v1');
const stands = (way) => path.join(drawn, 'final_rotations', `${way}.png`);
await sheet(
    path.join(room, 'owner'),
    180,
    ['south', 'south-east', 'east', 'north-east', 'north'].map((way) => [
        stands(way),
        ...STEPS.map((step) => (way === 'east' && step > 5 ? (step === 7 ? stands('south-west') : null) : path.join(drawn, 'walk_pmm_r11', way, `frame_00${step}.png`))),
    ]),
);

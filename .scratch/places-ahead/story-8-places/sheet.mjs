// Builds a labelled sheet: rows = places, columns = sources. Usage: node sheet.mjs <out> <label=pattern{slug}>... -- slug...
import sharp from 'sharp';
const args = process.argv.slice(2); const out = args.shift(); const cut = args.indexOf('--');
const cols = args.slice(0, cut).map((a) => a.split('=')); const slugs = args.slice(cut + 1);
const W = 300, H = 450, top = 34, left = 0;
const parts = [];
for (const [c, [label]] of cols.entries()) parts.push({ input: Buffer.from(`<svg width="${W}" height="${top}"><text x="${W / 2}" y="24" font-size="22" font-family="Arial" text-anchor="middle" fill="#fff">${String.fromCharCode(65 + c)} ${label}</text></svg>`), left: c * W, top: 0 });
for (const [r, slug] of slugs.entries()) for (const [c, [, pat]] of cols.entries()) {
    try { parts.push({ input: await sharp(pat.replace('{slug}', slug)).resize(W - 6, H - 6, { fit: 'cover' }).toBuffer(), left: c * W + 3, top: top + r * H + 3 }); } catch { }
}
await sharp({ create: { width: cols.length * W, height: top + slugs.length * H, channels: 3, background: '#222' } }).composite(parts).jpeg({ quality: 82 }).toFile(out);
console.log(out);

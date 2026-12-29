import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

import { AppConfig } from '../../config/app-config.js';
import { CutoutShapeMismatchError, ImageNotFoundError, InvalidImagePathError } from '../../errors/image.errors.js';
import { ImageData } from '../../service/model-gateway/model-gateway.js';

/** The extension a stored image gets, by MIME type; the inverse of MIME_TYPES. */
const EXTENSIONS: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
};

const MIME_TYPES: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
};

/**
 * The widths a thumbnail is made at (audit H33): a Gallery tile or a Home cover is at most about
 * 12rem wide, so 320 covers a phone's 2x screen and 640 a 3x one or the Story sheet's banner.
 * 1280 is the novel stage's: a cut-out or a place across a phone's whole screen (2026-11-22).
 */
export const THUMBNAIL_WIDTHS = [320, 640, 1280] as const;
export type ThumbnailWidth = (typeof THUMBNAIL_WIDTHS)[number];

/** Of a moving picture: its first frame alone, or the lighter moving file (.scratch/speed/issues/03-covers-on-home.md). */
export type ThumbnailKind = 'still' | 'light';

/**
 * The folder each kind is kept in, beside the plain widths. A changed recipe gets a new name here and
 * a new number in the address: browsers and this folder keep what was made for good.
 */
const KIND_FOLDERS: Record<ThumbnailKind, string> = { still: 'still', light: 'v2' };

/**
 * The lighter moving file. A 640 one is drawn 480 wide: under a phone's Cover (12rem at 3x is 576) that
 * is hard to tell from 640, and it is the one step that halves the weight without marks in the picture.
 */
const LIGHT: Record<ThumbnailWidth, { width: number; quality: number }> = {
    320: { width: 320, quality: 55 },
    640: { width: 480, quality: 40 },
    1280: { width: 480, quality: 40 },
};
/** A frame of the lighter file stands at least this long: at most ten a second. */
const LIGHT_FRAME_MS = 100;

export interface StoredImage {
    absolutePath: string;
    mimeType: string;
    size: number;
}

/**
 * The image folder on disk. The database only ever holds paths relative to it, so the
 * folder can be backed up and restored as one unit.
 */
@Injectable()
export class ImageStoreService {
    private readonly logger = new Logger(ImageStoreService.name);
    /** Thumbnails being made, so two requests for the same one make it once. */
    private readonly making = new Map<string, Promise<void>>();

    constructor(private readonly config: AppConfig) {}

    /**
     * Thumbnails live beside the image folder, never in it: they can be made again from the
     * images at any time, so the backup (which copies the image folder) leaves them out.
     */
    get thumbnailDir(): string {
        return `${this.config.imageDir}-thumbnails`;
    }

    /** `relativePath` uses `/` separators, as stored in the database. */
    async open(relativePath: string): Promise<StoredImage> {
        const absolutePath = this.resolve(relativePath);
        const mimeType = MIME_TYPES[path.extname(absolutePath).toLowerCase()];
        if (!mimeType) throw new ImageNotFoundError();

        const stats = await stat(absolutePath).catch(() => undefined);
        if (!stats?.isFile()) throw new ImageNotFoundError();

        return { absolutePath, mimeType, size: stats.size };
    }

    /**
     * A smaller WebP copy of the image, `width` pixels wide at most, made the first time it is
     * asked for and kept on disk. Every stored image has a name of its own (a replaced picture
     * gets a new one), so a thumbnail never goes stale. A picture the encoder can't read is
     * answered as it is, so the page still shows something.
     *
     * `kind` asks for a moving picture's first frame or its lighter file; a picture that does not
     * move has only the one thumbnail, and answers it.
     */
    async thumbnail(relativePath: string, width: ThumbnailWidth, kind?: ThumbnailKind): Promise<StoredImage> {
        const original = await this.open(relativePath);
        const absolutePath = this.thumbnailPath(relativePath, width, kind);
        const existing = await stat(absolutePath).catch(() => undefined);
        if (existing?.isFile()) return { absolutePath, mimeType: 'image/webp', size: existing.size };

        // Only a WebP moves (.scratch/cover-motion/spec.md).
        if (kind && !(original.mimeType === 'image/webp' && (await moves(original.absolutePath)))) return this.thumbnail(relativePath, width);

        let pending = this.making.get(absolutePath);
        if (!pending) {
            pending = this.makeThumbnail(original.absolutePath, absolutePath, width, kind).finally(() => this.making.delete(absolutePath));
            this.making.set(absolutePath, pending);
        }
        try {
            await pending;
        } catch (error) {
            this.logger.warn(`No thumbnail for ${relativePath}: ${error instanceof Error ? error.message : String(error)}`);
            return original;
        }
        const made = await stat(absolutePath);
        return { absolutePath, mimeType: 'image/webp', size: made.size };
    }

    private async makeThumbnail(from: string, to: string, width: ThumbnailWidth, kind?: ThumbnailKind): Promise<void> {
        // Read whole first, so libvips holds no handle on the file (Windows can't delete an open file).
        const input = await readFile(from);
        // A moving picture (an animated WebP Cover) keeps every frame; a still one is turned upright first.
        const animated = ((await sharp(input).metadata()).pages ?? 1) > 1;
        let bytes: Buffer;
        if (kind === 'light') {
            bytes = await lightCopy(input, LIGHT[width]);
        } else {
            const image = animated && !kind ? sharp(input, { animated: true }) : sharp(input).rotate();
            // Shrunk while it is read, the patches a moving WebP is made of leave thin lines at their edges.
            bytes = await image.resize({ width, withoutEnlargement: true, fastShrinkOnLoad: !animated }).webp({ quality: 78 }).toBuffer();
        }
        await mkdir(path.dirname(to), { recursive: true });
        // Written whole under another name first, so a reader never gets half a file.
        const partial = `${to}.${randomBytes(4).toString('hex')}.part`;
        await writeFile(partial, bytes);
        await rename(partial, to);
    }

    /** Where a thumbnail is kept; `relativePath` has been checked by `resolve` already. */
    private thumbnailPath(relativePath: string, width: ThumbnailWidth, kind?: ThumbnailKind): string {
        return path.join(this.thumbnailDir, kind ? `${width}-${KIND_FOLDERS[kind]}` : String(width), ...relativePath.split('/')) + '.webp';
    }

    /** The file's bytes, e.g. a Reference image to send along with a Snapshot. */
    async read(relativePath: string): Promise<ImageData> {
        const image = await this.open(relativePath);
        return { bytes: await readFile(image.absolutePath), mimeType: image.mimeType };
    }

    /** The extension a file of this type is stored with; undefined for a type the store can't serve. */
    static extensionFor(mimeType: string): string | undefined {
        return EXTENSIONS[mimeType.split(';')[0].trim().toLowerCase()];
    }

    /**
     * The type the bytes really are, read from their first bytes; undefined for anything the
     * store can't serve. For files from outside, whose declared type can't be trusted.
     */
    static sniffMimeType(bytes: Buffer): string | undefined {
        if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
        if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
        if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
        return undefined;
    }

    /**
     * The extension for an uploaded cut-out (.scratch/stage-pictures/spec.md, "Upload a cut-out"):
     * `png` or `webp`, only when the picture has at least one see-through pixel. Undefined for a
     * JPEG, a fully opaque picture or bytes that won't decode.
     */
    static async seeThroughExtension(bytes: Buffer): Promise<'png' | 'webp' | undefined> {
        const mimeType = ImageStoreService.sniffMimeType(bytes);
        if (mimeType !== 'image/png' && mimeType !== 'image/webp') return undefined;
        try {
            const { isOpaque } = await sharp(bytes).stats();
            return isOpaque ? undefined : mimeType === 'image/png' ? 'png' : 'webp';
        } catch {
            return undefined;
        }
    }

    /**
     * Refuses a cut-out of another shape than the stored picture it belongs to (.scratch/stage-pictures/spec.md,
     * "Upload a cut-out"); any size will do. A picture that won't decode has no shape to compare, so it refuses nothing.
     */
    async requireSameShape(picturePath: string, cutout: Buffer): Promise<void> {
        const picture = await shownSize((await this.read(picturePath)).bytes);
        const cut = await shownSize(cutout);
        if (picture && cut && !sameShape(picture, cut)) throw new CutoutShapeMismatchError();
    }

    /** Writes the bytes at `relativePath`, creating the folders on the way. */
    async write(relativePath: string, bytes: Buffer): Promise<void> {
        const absolutePath = this.resolve(relativePath);
        await mkdir(path.dirname(absolutePath), { recursive: true });
        await writeFile(absolutePath, bytes);
    }

    /** Deletes the file and its thumbnails if they are there; a file already gone is not an error. */
    async remove(relativePath: string): Promise<void> {
        await rm(this.resolve(relativePath), { force: true });
        for (const width of THUMBNAIL_WIDTHS) {
            for (const kind of [undefined, 'still', 'light'] as const) await rm(this.thumbnailPath(relativePath, width, kind), { force: true });
        }
    }

    private resolve(relativePath: string): string {
        const segments = relativePath.split('/');
        const unsafe = segments.some(
            (segment) =>
                segment === '' ||
                segment === '.' ||
                segment === '..' ||
                /[\\:\0]/.test(segment),
        );
        if (unsafe) throw new InvalidImagePathError();

        const absolutePath = path.resolve(this.config.imageDir, ...segments);
        // Belt and braces: the segment check above should already make escaping impossible.
        if (!absolutePath.startsWith(this.config.imageDir + path.sep)) {
            throw new InvalidImagePathError();
        }
        return absolutePath;
    }
}

interface Size {
    width: number;
    height: number;
}

/** The picture's size as a browser shows it, turned upright, read from its header; undefined when it can't be read. */
async function shownSize(bytes: Buffer): Promise<Size | undefined> {
    try {
        const { width, height, orientation = 1 } = await sharp(bytes).metadata();
        return orientation >= 5 ? { width: height, height: width } : { width, height };
    } catch {
        return undefined;
    }
}

/** Whether one is the other scaled, give or take the one pixel of the smaller that scaling to whole pixels can cost. */
function sameShape(a: Size, b: Size): boolean {
    return Math.abs(a.width * b.height - b.width * a.height) <= Math.max(a.width, a.height, b.width, b.height);
}

/** Whether the picture has more than one frame, read from its header. */
async function moves(absolutePath: string): Promise<boolean> {
    try {
        // Read whole, so no handle stays on the file (see `makeThumbnail`).
        return ((await sharp(await readFile(absolutePath)).metadata()).pages ?? 1) > 1;
    } catch {
        return false;
    }
}

/**
 * A moving picture made light: smaller, fewer frames a second, a lower quality. It starts on the same
 * frame, and each frame kept stands until the next one kept, so it takes as long as before.
 */
async function lightCopy(input: Buffer, { width, quality }: { width: number; quality: number }): Promise<Buffer> {
    const { data, info } = await sharp(input, { animated: true })
        .resize({ width, withoutEnlargement: true, fastShrinkOnLoad: false })
        .raw()
        .toBuffer({ resolveWithObject: true });
    const { delay = [], loop = 0, pages = 1 } = await sharp(input, { animated: true }).metadata();
    const pageHeight = info.height / pages;
    const frameBytes = data.length / pages;

    const kept: number[] = [];
    const delays: number[] = [];
    for (let frame = 0; frame < pages; frame++) {
        if (frame === 0 || delays[delays.length - 1] >= LIGHT_FRAME_MS) {
            kept.push(frame);
            delays.push(0);
        }
        delays[delays.length - 1] += delay[frame] ?? LIGHT_FRAME_MS;
    }
    const frames = Buffer.concat(kept.map((frame) => data.subarray(frame * frameBytes, (frame + 1) * frameBytes)));
    return sharp(frames, { raw: { width: info.width, height: pageHeight * kept.length, channels: info.channels, pageHeight } })
        .webp({ quality, loop, delay: delays })
        .toBuffer();
}

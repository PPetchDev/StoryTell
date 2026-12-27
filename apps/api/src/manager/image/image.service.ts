import { Injectable } from '@nestjs/common';

import { ImageNotFoundError, InvalidThumbnailKindError, InvalidThumbnailWidthError } from '../../errors/image.errors.js';
import { PersonaModelService } from '../../model/persona/persona.service.js';
import { StoryModelService } from '../../model/story/story.service.js';
import { ImageStoreService, StoredImage, THUMBNAIL_WIDTHS, ThumbnailKind, ThumbnailWidth } from '../../store/image/image-store.service.js';

/** A Story's own folder inside one kind of image folder: `snapshots/story-12/…`, `covers/story-12/…`. */
// Any case and trailing dots or spaces: Windows reads `STORY-12.` as the same folder as `story-12`.
const STORY_FOLDER = /^[^/]+\/story-(\d+)[. ]*\//i;
/** A Persona's own folder: `personas/persona-7/…` (.scratch/persona-image/spec.md). */
const PERSONA_FOLDER = /^personas[. ]*\/persona-(\d+)[. ]*\//i;
/** Anything else under `personas` belongs to nobody, and is served to nobody. */
const PERSONAS_ROOT = /^personas[. ]*\//i;

@Injectable()
export class ImageManagerService {
    constructor(
        private readonly imageStore: ImageStoreService,
        private readonly storyModel: StoryModelService,
        private readonly personaModel: PersonaModelService,
    ) {}

    /**
     * The image, or with `width` its WebP thumbnail at that width (audit H33). An image in a
     * Story's folder is served only to that Story's Account (.scratch/accounts/spec.md: "Images"),
     * and a Persona's picture only to the Persona's; to anyone else it is not found. With `width`,
     * `still` "1" answers a moving picture's first frame and `version` "2" its lighter moving file
     * (.scratch/speed/issues/03-covers-on-home.md).
     */
    async openImage(relativePath: string, width?: string, still?: string, version?: string): Promise<StoredImage> {
        const normal = relativePath.replace(/\\/g, '/');
        const story = STORY_FOLDER.exec(normal);
        if (story && !(await this.storyModel.exists(Number(story[1])))) throw new ImageNotFoundError();
        const persona = PERSONA_FOLDER.exec(normal);
        if (persona ? !(await this.personaModel.findOne(Number(persona[1]))) : PERSONAS_ROOT.test(normal)) throw new ImageNotFoundError();
        const kind = thumbnailKind(still, version);
        if (width === undefined) {
            if (kind) throw new InvalidThumbnailKindError();
            return this.imageStore.open(relativePath);
        }
        const wanted = Number(width);
        if (!THUMBNAIL_WIDTHS.includes(wanted as ThumbnailWidth)) throw new InvalidThumbnailWidthError(THUMBNAIL_WIDTHS);
        return this.imageStore.thumbnail(relativePath, wanted as ThumbnailWidth, kind);
    }
}

/** A wrong value is refused, never ignored: the browser keeps for good what an address answered. */
function thumbnailKind(still: string | undefined, version: string | undefined): ThumbnailKind | undefined {
    if (still === undefined && version === undefined) return undefined;
    if (still === '1' && version === undefined) return 'still';
    if (still === undefined && version === '2') return 'light';
    throw new InvalidThumbnailKindError();
}

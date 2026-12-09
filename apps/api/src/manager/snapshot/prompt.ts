import { UnparseableOutputError } from '../../errors/model-gateway.errors.js';
import { MAX_REFERENCE_IMAGES, PromptMessage } from '../../service/model-gateway/model-gateway.js';
import { loreEntryText, PromptLoreEntry } from '../chat/lore/lore-select.js';
import { DEFAULT_IMAGE_STYLE } from '../reference-image/prompt.js';
import { Pov } from '../../model/story/entities/story.entity.js';
import type { PictureRating } from '../../model/settings/entities/settings.entity.js';

/**
 * The Snapshot's two prompts (spec: "Snapshot flow"). Pure logic over plain inputs: the
 * manager gathers them. A V4 Flash call writes the scene and picks who is in frame; the
 * image prompt is then put together here, so the rules that must always hold (the camera at the player's eyes,
 * at most 3 Characters, fictional adults, every in-frame Character's Appearance restated)
 * never depend on the small model remembering them.
 */

/** Spec: "showing at most 3 Characters", one Reference image each. */
export const MAX_IN_FRAME = MAX_REFERENCE_IMAGES;
/** How many of the latest Messages, up to the one the camera acts on, the scene is written from. */
export const SNAPSHOT_RECENT_MESSAGES = 6;
export const SNAPSHOT_PROMPT_MAX_TOKENS = 600;
/** The longest Snapshot prompt the user may leave before drawing (the writer's is at most ~120 words). */
export const SNAPSHOT_PROMPT_TEXT_MAX = 2_000;

export interface SnapshotCastMember {
    name: string;
    appearance: string;
    /** What they are wearing right now in this Chat (.scratch/info-box/spec.md); left out or empty when the story has not shown it. */
    outfit?: string | null;
    /** The author's Wardrobes for them, in order (.scratch/outfit-references/spec.md); left out or empty for none. */
    wardrobes?: SnapshotWardrobe[];
}

/** A Wardrobe as the scene writer reads it: its name and the words for the clothing. */
export interface SnapshotWardrobe {
    name: string;
    words: string;
}

export interface SnapshotPromptInput {
    /** The worn identity: whose eyes the camera is. Its description is the only user detail there is. */
    identity: { name: string; description: string };
    /** The Story's person, which the scene is written in; second person when left out, as a new Story is. */
    pov?: Pov;
    /** How far the picture may go (Settings); 18+ (no rule) when left out. */
    pictureRating?: PictureRating;
    setting: string;
    /** The Story's art style, which the writer strips down to how the image is drawn. */
    imageStyle: string;
    cast: SnapshotCastMember[];
    /** Non-archived Memories with `{user}` already rendered. */
    memories: string[];
    /** Oldest first, ending with the Message the camera acts on. */
    messages: Array<{ speaker: string; text: string }>;
    hint: string;
    /** The Characters the hint names; when there are any, exactly they are in frame. */
    hintNames: string[];
    /** The Chat's Time of day (spec: "Story clock"); null or left out while there is none. */
    timeOfDay?: string | null;
    /** The Chat's Place and Weather (.scratch/info-box/spec.md); null or left out while the story has not made them clear. */
    place?: string | null;
    weather?: string | null;
    /** The Lore the moment brings up (spec: "Lore"), already selected; left out or empty for none. */
    lore?: PromptLoreEntry[];
}

/**
 * The scene is shown to the player before it is drawn, so it speaks in the Story's own person,
 * as the Narrator does. Told nothing, the writer wrote "I stand…" in second-person Stories.
 */
const SCENE_PERSON: Record<Pov, (name: string) => string> = {
    [Pov.First]: (name) => `Write "scene" in the first person: ${name} is "I" ("I stand by the door"), never "you" and never by name.`,
    [Pov.Second]: (name) => `Write "scene" in the second person: ${name} is "you" ("You stand by the door"), never "I" and never by name.`,
    [Pov.Third]: (name) => `Write "scene" in the third person: ${name} by name ("${name} stands by the door"), never "I" or "you".`,
};

/** At 16+ the writer keeps an ordinary moment to fanservice; a moment the story makes explicit is drawn as it is. */
const WRITER_RATING_16 =
    '- Picture rating 16+: keep the image suggestive at most, as in a game rated 16+. Revealing outfits, swimwear, lingerie, steam and a low neckline are fine; nobody is nude and no sexual act is shown. Only when the story at this moment has someone nude or a sexual act may the scene show it.';
/** The same for the image model, which otherwise undresses a bath or a bedroom on its own. */
const IMAGE_RATING_16 = 'Rated 16+: nobody is nude and no sexual act is shown, unless the scene above describes it.';

/** A cast member's Wardrobes on their cast line: each by name with its words. */
function wardrobeLine(member: SnapshotCastMember): string {
    const wardrobes = member.wardrobes ?? [];
    return wardrobes.length > 0 ? ` Wardrobes: ${wardrobes.map((wardrobe) => `"${wardrobe.name}": ${wardrobe.words.trim()}`).join(' ')}` : '';
}

/**
 * How the writer picks a Wardrobe (.scratch/outfit-references/spec.md, "Scene writer"): what the story
 * tracks wins, else what fits the place, time and occasion, else none.
 */
const WARDROBE_RULES = `Wardrobes are outfits the author wrote for a Character. For each Character in frame who has Wardrobes, pick one in "wardrobes":
- What the story has them wearing wins: when it matches one of their Wardrobes, pick that one; when it matches none, pick none.
- With nothing tracked, pick the Wardrobe that fits this place, the time and the occasion.
- A picked Wardrobe replaces every piece of clothing and jewellery their Appearance describes; describe its clothing in "scene".
- When none fits, pick none (null) and describe their clothing as the rules say.`;

export function snapshotPromptMessages(input: SnapshotPromptInput): PromptMessage[] {
    const name = input.identity.name;
    const dressed = input.cast.filter((member) => (member.wardrobes ?? []).length > 0);
    // The template lists this Story's own pieces: given a fixed example, the writer copied it.
    const template = JSON.stringify({
        pieces: Object.fromEntries(stylePieces(input.imageStyle).map((piece) => [piece, '?'])),
        in_frame: ['Name'],
        // Only asked for when someone has Wardrobes, so a Story without any is written as before.
        ...(dressed.length > 0 ? { wardrobes: Object.fromEntries(dressed.map((member) => [member.name, 'a Wardrobe name or null'])) } : {}),
        scene: 'one paragraph of at most 120 words',
    });
    const system = `You write the scene for one image of the latest moment of an interactive story. The image is seen through the eyes of ${name}, the character the user plays.

Rules:
- Point of view: the camera is ${name}'s eyes. Never show ${name}, not even hands or sleeves at the edge of the frame, unless the story at this moment puts part of ${name} in view (curled in someone's lap, a hand held out): then say exactly which part and where.
- ${name} keeps the body their description gives: never turn ${name} into an animal or any other form unless the latest Message says so in words. When part of ${name} is in view, describe it from ${name}'s description, with its colours (hair, ears, tail).
- ${SCENE_PERSON[input.pov ?? Pov.Second](name)}${input.pictureRating === '16+' ? `\n${WRITER_RATING_16}` : ''}
- Pick who is in frame: at most ${MAX_IN_FRAME} of the listed Characters, only ones present at this moment, by their exact names. An empty list is fine for a place with nobody in it.
- Everyone shown is a fictional adult with an adult face and body; describe nobody in words that make them read as a child.
- Describe the moment concretely: the place, the light, each Character's pose, expression and action, and what each one is wearing right now. Always name the clothing. Take it from the story so far; where the story has not said, dress each Character for this place, time and what they are doing, in the spirit of their Appearance: its formal or ceremonial dress, crowns and regalia only for an occasion that calls for them.
- Say where ${name} stands, which way the camera looks, and what fills the background behind the Characters. Keep the place's layout as the story and the hint give it: indoors or out, walls, doors, windows and openings, and nothing they rule out. Whatever ${name} stands in or looks through (a doorway, a window, a gap) frames the view or is behind the camera; never draw a second one.
- Say the time of day and where the light comes from, as the story has it at this moment.
- Give each Character a natural, candid pose caught mid-movement: weight shifted, a turn of the body, a tilt of the head, hands busy with something. Never a stiff, arms-down stand, and never "frozen" or "still".
- Where the hint says what should be seen, keep it in view: a Character whose front the hint wants seen faces the camera.
- Lasting changes from the story (a new scar, a haircut) override the Appearance: mention them.
- Do not describe the art style or quote dialogue in "scene"; the image has no text or captions.
- "pieces": label every piece of the art style. "drawing" when the piece says only how the image is drawn (medium, linework, shading, colour palette, rendering, film or paint texture). Otherwise what it names: "place" (a place, landscape or building), "object", "time" (a time of day or season), "weather" or "light" (a light or what it does, such as glow, shine or reflections). A piece that names any of those is never "drawing", even when it suits this moment: the scene sets them.

Reply with JSON only, replacing each "?" with that piece's label:
${template}`;

    const sections = [
        `Setting:\n${input.setting.trim() || '(none)'}`,
        ...(input.lore && input.lore.length > 0
            ? [`Lore this moment brings up (how these places, peoples and things are in this world):\n${input.lore.map(loreEntryText).join('\n\n')}`]
            : []),
        `The art style, in pieces:\n${stylePieces(input.imageStyle).map((piece) => `- ${piece}`).join('\n')}`,
        `Characters:\n${input.cast
            .map((member) => `- ${member.name}: ${member.appearance.trim() || '(no Appearance written)'}${member.outfit?.trim() ? ` Wearing right now: ${member.outfit.trim()}.` : ''}${wardrobeLine(member)}`)
            .join('\n')}`,
        `${name} (the viewer): ${input.identity.description.trim() || '(no description)'}`,
        `Memory:\n${input.memories.length > 0 ? input.memories.map((text) => `- ${text}`).join('\n') : '(none)'}`,
        `The latest Messages, oldest first; the image shows the end of the last one:\n${input.messages.map((message) => `[${message.speaker}]\n${message.text}`).join('\n\n')}`,
    ];
    if (input.timeOfDay) sections.push(`The time of day at this moment is ${input.timeOfDay}: the light must match it.`);
    if (input.place?.trim()) sections.push(`The story is at this place now: ${input.place.trim()}.`);
    if (input.weather?.trim()) sections.push(`The weather at this moment: ${input.weather.trim()}.`);
    if (input.cast.some((member) => member.outfit?.trim())) {
        sections.push('Where a Character has "Wearing right now", that is what they wear in the image, unless the latest Messages change it.');
    }
    if (dressed.length > 0) sections.push(WARDROBE_RULES);
    if (input.hint.trim() !== '') {
        sections.push(`The user's hint for this image, which you follow: ${input.hint.trim()}`);
    }
    if (input.hintNames.length > 0) {
        sections.push(`The hint names who is in frame: "in_frame" must be exactly ${JSON.stringify(input.hintNames)}.`);
    }
    // Last, where the small writer reads it best: it kept "frozen" poses and back views the hint
    // ruled out while these sat only in the rules (seen 2026-11-05).
    const checks = [
        `It says where ${name} stands, which way the camera looks, what fills the background, the time of day and where the light comes from.`,
        'Every pose is caught mid-movement, and the words "frozen", "still" and "motionless" are not in it.',
        'Every art style piece has a label in "pieces", and only pieces about how the image is drawn are "drawing".',
    ];
    if (input.hint.trim() !== '') {
        checks.push(
            'Everything the hint asks to see faces the camera and is in view: nobody turns their back or looks over their shoulder unless the hint asks for it.',
        );
    }
    sections.push(`Before you answer, check the scene:\n${checks.map((check) => `- ${check}`).join('\n')}`);
    return [
        { role: 'system', content: system },
        { role: 'user', content: sections.join('\n\n') },
    ];
}

const fold = (text: string) => text.trim().toLocaleLowerCase();

/** The Story's art style, or the default when it has none. */
function effectiveStyle(imageStyle: string): string {
    return imageStyle.trim() === '' ? DEFAULT_IMAGE_STYLE : imageStyle.trim();
}

/** The art style cut at its commas and semicolons, which is how styles are written. */
export function stylePieces(imageStyle: string): string[] {
    return effectiveStyle(imageStyle)
        .split(/[,;]/)
        .map((piece) => piece.trim())
        .filter((piece) => piece !== '');
}

/**
 * The art style for one Snapshot: only the pieces the writer labelled as saying how the image is
 * drawn, in the Story's own words and order. A style can name a place or a light ("golden-hour
 * light over open grassland"), and drawn literally that put daylight grassland behind a closed
 * tent at night (seen 2026-11-05). With no piece labelled "drawing", the whole style stays.
 */
export function drawingStyle(imageStyle: string, labels: Record<string, string> | null): string {
    const byPiece = new Map(Object.entries(labels ?? {}).map(([piece, label]) => [fold(piece), fold(label)]));
    const kept = stylePieces(imageStyle).filter((piece) => byPiece.get(fold(piece)) === 'drawing');
    return kept.length > 0 ? kept.join(', ') : effectiveStyle(imageStyle);
}

export interface SnapshotScene {
    inFrame: string[];
    scene: string;
    /** The writer's label for each art style piece, keyed by the piece; null when it gave none. */
    pieceLabels: Record<string, string> | null;
    /** The Wardrobe the writer picked per Character, keyed by the name it wrote; null for none. Empty when it gave none. */
    wardrobePicks: Record<string, string | null>;
}

/**
 * The Wardrobe the writer picked for this Character, by name in any case; null when it picked none
 * or a name that is not one of theirs (.scratch/outfit-references/spec.md: "counts as none").
 */
export function pickedWardrobe<T extends SnapshotWardrobe>(member: { name: string; wardrobes?: T[] }, picks: Record<string, string | null>): T | null {
    const entry = Object.entries(picks).find(([written]) => fold(written) === fold(member.name));
    const picked = entry?.[1];
    if (typeof picked !== 'string') return null;
    return (member.wardrobes ?? []).find((wardrobe) => fold(wardrobe.name) === fold(picked)) ?? null;
}

/** Reads the prompt writer's JSON. Throws `UnparseableOutputError` when there is no scene to draw. */
export function parseSnapshotScene(text: string): SnapshotScene {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new UnparseableOutputError('The Snapshot prompt writer wrote no JSON object.');
    let json: unknown;
    try {
        json = JSON.parse(match[0]);
    } catch (error) {
        throw new UnparseableOutputError(`The Snapshot prompt's JSON could not be read: ${(error as Error).message}`);
    }
    const record = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
    const scene = typeof record.scene === 'string' ? record.scene.trim() : '';
    if (scene === '') throw new UnparseableOutputError('The Snapshot prompt writer wrote no scene.');
    const inFrame = Array.isArray(record.in_frame)
        ? record.in_frame.filter((name): name is string => typeof name === 'string' && name.trim() !== '').map((name) => name.trim())
        : [];
    const pieces = record.pieces;
    const pieceLabels =
        typeof pieces === 'object' && pieces !== null && !Array.isArray(pieces)
            ? Object.fromEntries(Object.entries(pieces).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
            : null;
    const wardrobes = record.wardrobes;
    const wardrobePicks =
        typeof wardrobes === 'object' && wardrobes !== null && !Array.isArray(wardrobes)
            ? Object.fromEntries(Object.entries(wardrobes).filter((entry): entry is [string, string | null] => typeof entry[1] === 'string' || entry[1] === null))
            : {};
    return { inFrame, scene, pieceLabels, wardrobePicks };
}

/** The cast's names the hint mentions as whole words, in the order the hint mentions them. */
export function namesInHint(hint: string, cast: SnapshotCastMember[]): string[] {
    const found: Array<{ name: string; at: number }> = [];
    for (const member of cast) {
        const name = member.name.trim();
        if (name === '') continue;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const at = hint.search(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu'));
        if (at >= 0) found.push({ name, at });
    }
    return found.sort((a, b) => a.at - b.at).map((entry) => entry.name);
}

/**
 * Who is drawn: the hint's names when it gives any (spec: "using the hint's names if it gives
 * any"), else the writer's pick. Names outside the cast are dropped, and at most MAX_IN_FRAME stay.
 */
export function pickInFrame<T extends SnapshotCastMember>(cast: T[], written: string[], hintNames: string[]): T[] {
    const picked: T[] = [];
    for (const name of hintNames.length > 0 ? hintNames : written) {
        const member = cast.find((candidate) => fold(candidate.name) === fold(name));
        if (member && !picked.includes(member)) picked.push(member);
    }
    return picked.slice(0, MAX_IN_FRAME);
}

export interface InFrameCharacter extends SnapshotCastMember {
    /** 1-based position among the reference images sent; null for a Character drawn from text alone. */
    referenceImage: number | null;
    /**
     * The Wardrobe the writer picked; `fromPicture` when its picture is the reference image sent in place
     * of the Reference image. Left out or null for none.
     */
    wardrobe?: (SnapshotWardrobe & { fromPicture: boolean }) | null;
}

/** The in-frame line's picture clause and its Wardrobe sentence, for one Character. */
function inFrameSource(character: InFrameCharacter): { source: string; after: string } {
    const wardrobe = character.wardrobe;
    const replaces = ' The Wardrobe replaces any clothing or jewellery the Appearance names.';
    if (wardrobe && wardrobe.fromPicture && character.referenceImage !== null) {
        return {
            source:
                `, the same person as in reference image ${character.referenceImage}, wearing exactly the clothing that reference image shows ` +
                `(their "${wardrobe.name}" Wardrobe: ${wardrobe.words.trim()}), with the same face, hair, build and art style, ` +
                `in the pose the scene gives (never the reference image's pose, framing or plain background)`,
            after: replaces,
        };
    }
    const source =
        character.referenceImage === null
            ? ''
            : `, the same person as in reference image ${character.referenceImage}, with the same face, hair, build and art style, ` +
              `in the pose and clothing the scene gives (never the reference image's pose, clothing, framing or plain background)`;
    return { source, after: wardrobe ? ` Wearing their "${wardrobe.name}" Wardrobe: ${wardrobe.words.trim()}${replaces}` : '' };
}

/**
 * How much of the viewer's description the image prompt carries. A Role's Description and first
 * sections (its look, as authors write them) fit; the rest (personality, history) would only crowd
 * the hosts' prompt limits (Alibaba cuts at 5,000 characters).
 */
export const IDENTITY_LOOK_MAX = 1_200;

/** The viewer's description on one line, cut at a word to IDENTITY_LOOK_MAX. */
function identityLookLine(description: string): string {
    const flat = description.replace(/\s+/g, ' ').trim();
    if (flat.length <= IDENTITY_LOOK_MAX) return flat;
    const cut = flat.slice(0, IDENTITY_LOOK_MAX + 1);
    const space = cut.lastIndexOf(' ');
    return (space > 0 ? cut.slice(0, space) : cut.slice(0, IDENTITY_LOOK_MAX)).trim();
}

/**
 * The image model's prompt. Ticket 18 found that traits left out of the prompt drift (eye
 * colour, in the anime style), so every in-frame Character's Appearance is restated here.
 */
export function snapshotImagePrompt(input: {
    identityName: string;
    /**
     * The worn identity's description (Persona, or Role with its sections), for any part of the viewer
     * the scene puts in view. Without it a fox demi-human's tail was drawn as a whole orange fox
     * (live Snapshot 128, 2026-12-09). Left out or blank adds no line.
     */
    identityLook?: string;
    scene: string;
    /** The user's hint, given to the image model too: the writer let it slip (a back view the hint ruled out). */
    hint?: string;
    imageStyle: string;
    /** The writer's labels for the art style pieces; null or left out keeps the whole style. */
    pieceLabels?: Record<string, string> | null;
    inFrame: InFrameCharacter[];
    /** How far the picture may go (Settings); 18+ (no line) when left out. */
    pictureRating?: PictureRating;
}): string {
    const style = drawingStyle(input.imageStyle, input.pieceLabels ?? null);
    const lines = [
        // "At most a glimpse of hands" drew stray hands, knees and cloaks at the frame's edge on Wan
        // (live, 2026-12-05); with the viewer kept out entirely the edges came out clean.
        // The story may still put part of the viewer in view (Rin as a fox curled in a lap, live 2026-12-05).
        `Seen through the eyes of ${input.identityName}, the viewer: ` +
            `no hands, arms, legs, feet, clothes or any other part of ${input.identityName} anywhere in the frame, not even at the edges, ` +
            `except a part of ${input.identityName} the scene below names, drawn only as and where it says. ` +
            `A candid moment: everyone does what the scene says, none of them posing for the viewer.`,
        input.scene,
    ];
    const look = identityLookLine(input.identityLook ?? '');
    if (look !== '') lines.push(`Where the scene shows any part of ${input.identityName}: ${look}`);
    if (input.pictureRating === '16+') lines.push(IMAGE_RATING_16);
    if (input.hint && input.hint.trim() !== '') {
        lines.push(`The user asked for this image: ${input.hint.trim()}. Where the scene above differs, follow this.`);
    }
    if (input.inFrame.length === 0) {
        lines.push('Nobody else is in frame.');
    } else {
        lines.push(
            `In frame, and nobody else (fictional adults, each drawn exactly as described; where the scene above names a lasting change or clothing, the scene wins):`,
            ...input.inFrame.map((character) => {
                const { source, after } = inFrameSource(character);
                // An Appearance like "slight, short, the youngest" drew a childlike figure (seen 2026-11-05).
                return `- ${character.name}${source}, drawn as a grown adult with an adult face and adult body proportions. Appearance: ${character.appearance.trim()}${after}`;
            }),
        );
    }
    lines.push(
        // Backs up `drawingStyle` for a style kept whole, or a place or light the writer missed.
        'The art style below sets only how the image is drawn; the place, the time of day and the light come from the scene above.',
        `Art style: ${style}.`,
        'Only fictional adults. No text, no captions, no watermark.',
    );
    return lines.join('\n');
}

import {
    parseSnapshotScene,
    PLAYER_LOOK_MAX,
    playerLook,
    SNAPSHOT_IMAGE_PROMPT_MAX,
    snapshotImagePrompt,
    snapshotPromptMessages,
    SnapshotPromptInput,
} from '../src/manager/snapshot/prompt.js';
import { Pov } from '../src/model/story/entities/story.entity.js';

// The Snapshot prompt is shown to the player before it is drawn, so its scene speaks in the Story's
// own person: a second-person Story reads "You stand…", never "I stand…". The person changes only the
// wording: the camera picks its view, and the player's character is in it when the moment is about them.

const input: SnapshotPromptInput = {
    identity: { name: 'Ash', description: 'The new keeper.' },
    setting: 'A lighthouse.',
    imageStyle: 'oil painting',
    cast: [{ name: 'Mira', appearance: 'Tall.' }],
    memories: [],
    messages: [{ speaker: 'Story', text: '@Mira: Mind the step.' }],
    hint: '',
    hintNames: [],
};
const rules = (pov: Pov): string => snapshotPromptMessages({ ...input, pov })[0].content;

describe("Snapshot scene writer: the Story's person", () => {
    it('writes the scene in the second person for a second-person Story', () => {
        expect(rules(Pov.Second)).toContain('Write "scene" in the second person: Ash is "you" ("You stand by the door"), never "I" and never by name.');
    });

    it('writes it in the first person, or by name in the third, when the Story is told that way', () => {
        expect(rules(Pov.First)).toContain('Write "scene" in the first person: Ash is "I" ("I stand by the door"), never "you" and never by name.');
        expect(rules(Pov.Third)).toContain('Write "scene" in the third person: Ash by name ("Ash stands by the door"), never "I" or "you".');
    });
});

// The owner, 2026-12-09: "the camera can't always be fixed at my eyes; what matters in the shot is me".
describe('Snapshot: the player in the picture', () => {
    const RIN =
        'Rin died in her old life on Earth and woke reborn as a nine-tailed fox demi-human. She still looks like a grown woman in her mid-twenties. She has never once checked her level.\n\n' +
        'Appearance: She is tall and curvy. She has large warm amber eyes, long fluffy silver-white hair with small gold hairpins, and big fluffy fox ears tipped in black.\n\n' +
        'Nine tails: Her nine plush fox tails are ink-black with snowy white tips.\n\n' +
        'Outfit: She wears a white and pale sea-green gown, a loose red over-robe with wide sleeves and gold anklets on bare feet.\n\n' +
        'Three hundred years in the wood: Slimes at dawn, garden, tea, naps in the sun. Her news of the kingdom is a century out of date.\n\n' +
        'Everyday Rin: She loves sweets, good tea and cute things, and laughs easily.';
    const fox: SnapshotPromptInput = {
        ...input,
        identity: { name: 'Rin', description: RIN },
        cast: [],
        messages: [{ speaker: 'Rin', text: '*I pull the blanket over my head and fold my ears down.*' }],
    };
    const system = () => snapshotPromptMessages(fox)[0].content;
    const playerLead =
        "- Rin, the character the user plays, the same person as in reference image 1, with the same face, hair, colours, build and art style, in the pose the scene gives (never the reference image's pose, framing or plain background), " +
        'drawn as a grown adult with an adult face and adult body proportions, where and as the scene puts them: in its pose, and hidden where it covers them ' +
        '(under a blanket only what the scene says shows; the clothing below shows only where the scene leaves it in view). ' +
        "Look, whose colours win over the scene's; never an animal or another form unless the scene says so: ";
    const scene = 'From the doorway, the camera looks at the bed: you are a lump under the quilt, black-tipped tails spilling out.';
    const image = (options: { inFrame?: boolean; reference?: number | null; guests?: Array<{ name: string; appearance: string; referenceImage: number | null }> } = {}) =>
        snapshotImagePrompt({
            identityName: 'Rin',
            identityLook: RIN,
            ...(options.inFrame === undefined ? {} : { identityInFrame: options.inFrame }),
            ...(options.reference === undefined ? {} : { identityReferenceImage: options.reference }),
            scene,
            imageStyle: 'anime',
            inFrame: options.guests ?? [],
        });

    it("lets the camera pick its view, with the player as the main subject when the moment is about them", () => {
        expect(system()).toContain(
            '- The camera: pick the view that best shows the latest moment. When the moment is about Rin (what Rin does, feels or says, or where Rin is), Rin is the main subject: ' +
                'in frame, seen from outside like any Character, whole or in part as the moment needs. When it is not, Rin may be out of frame. ' +
                'When the moment is about Rin and others together (they come to Rin, talk about Rin, Rin hides from them), one view holds Rin and them, Rin nearest the camera. ' +
                '"player_in_frame" is true when any of Rin is in the picture, false when none is.',
        );
        expect(system()).toContain('"player_in_frame":true');
        expect(system()).toContain('"scene":"one paragraph of at most 120 words of what the camera sees, opening with where the camera is and which way it looks"');
        expect(system()).not.toContain("the camera is Rin's eyes");
        expect(system()).not.toContain('seen through the eyes of');
        expect(system()).not.toContain('Never show Rin');
        expect(snapshotPromptMessages(fox)[1].content).toContain(`Rin (the character the user plays): ${RIN}`);
    });

    // Live, 2026-12-09 (Snapshot 128): a nine-tailed fox demi-human woman hugging her own tail was written
    // "curled in fox form", and drawn as an orange fox.
    it('tells the scene writer never to turn the player into an animal, and to describe them from their description', () => {
        expect(system()).toContain(
            '- Rin keeps the body their description gives: never turn Rin into an animal or any other form unless the latest Message says so in words. ' +
                "Describe Rin from Rin's description, with its colours (hair, ears, tails, clothing).",
        );
    });

    // Live, 2026-12-09 (Snapshot 130): Rin lay under the blanket with her ears folded while the visitors
    // backed away, and the writer stood her at the window to watch them go.
    it('keeps the player where the latest Message leaves them, and others where they really are', () => {
        expect(system()).toContain(
            '- Keep Rin where and as the latest Message leaves them (lying in bed, under a blanket, eyes shut, ears folded): ' +
                'never move Rin to a window, a door or anywhere else to show others. ' +
                'When a blanket or anything else covers Rin, say what of Rin still shows (the top of the head, folded ears, a tail spilling out) and that the rest is under it. ' +
                'A Character somewhere else is in frame only where one view holds both as they really are (seen through a window or a doorway past Rin); never bring them to Rin.',
        );
        expect(system()).toContain('Rin is never in "in_frame"');
        // Real draw, 2026-12-09: Cecile was in "in_frame" but nowhere in the scene, and Wan put her in Rin's room.
        expect(snapshotPromptMessages(fox)[1].content).toContain('- Everyone in "in_frame" is in the scene, by name, with where they are; anyone the scene leaves out is not in "in_frame".');
    });

    it('reads whether the writer put the player in the picture, and takes them as in it when it did not say', () => {
        const read = (extra: Record<string, unknown>) => parseSnapshotScene(JSON.stringify({ in_frame: [], scene: 'A room.', ...extra })).playerInFrame;
        expect(read({ player_in_frame: true })).toBe(true);
        expect(read({ player_in_frame: false })).toBe(false);
        expect(read({ player_in_frame: 'false' })).toBe(false);
        expect(read({})).toBe(true);
    });

    it('draws the player first among those in frame, from their picture and their look, and drops the eyes-of framing', () => {
        const text = image({ inFrame: true, reference: 1, guests: [{ name: 'Cecile', appearance: 'Auburn hair.', referenceImage: 2 }] });
        const lines = text.split('\n');
        expect(lines[0]).toBe('A candid moment: everyone does what the scene says, none of them posing for the camera.');
        expect(lines[1]).toBe(scene);
        expect(lines[2]).toBe(
            'In frame, and nobody else (fictional adults, each drawn exactly as described; where the scene above names a lasting change or clothing, the scene wins):',
        );
        expect(lines[3]).toBe(playerLead + playerLook(RIN));
        expect(lines[4]).toContain('- Cecile, the same person as in reference image 2');
        expect(text).not.toContain('Seen through the eyes');
        expect(text).not.toContain('no hands, arms');
    });

    it('names no reference image for a player without a picture', () => {
        const line = image({ inFrame: true }).split('\n')[3];
        expect(line.startsWith('- Rin, the character the user plays, drawn as a grown adult')).toBe(true);
        expect(line).not.toContain('reference image');
    });

    it('leaves the player out when the writer did, or when not told', () => {
        expect(image({ inFrame: false })).not.toContain('- Rin');
        expect(image({ inFrame: false })).toContain('Nobody else is in frame.');
        expect(image()).toBe(image({ inFrame: false }));
    });

    it("sends the player's look, sections and sentences about how they look, without their history or temper", () => {
        expect(playerLook(RIN)).toBe(
            'Rin died in her old life on Earth and woke reborn as a nine-tailed fox demi-human. She still looks like a grown woman in her mid-twenties. ' +
                'Appearance: She is tall and curvy. She has large warm amber eyes, long fluffy silver-white hair with small gold hairpins, and big fluffy fox ears tipped in black. ' +
                'Nine tails: Her nine plush fox tails are ink-black with snowy white tips. ' +
                'Outfit: She wears a white and pale sea-green gown, a loose red over-robe with wide sleeves and gold anklets on bare feet.',
        );
        // "nine-tailed" names the tails too.
        expect(playerLook('A nine-tailed fox spirit. She bakes bread.')).toBe('A nine-tailed fox spirit.');
    });

    it('sends a description with no look words as it is, and cuts a long look at a word', () => {
        expect(playerLook('The new keeper, a former sailor.')).toBe('The new keeper, a former sailor.');
        const long = playerLook('Silver hair and black tails. '.repeat(60));
        expect(long.length).toBeLessThanOrEqual(PLAYER_LOOK_MAX);
        expect(long.startsWith('Silver hair and black tails.')).toBe(true);
        expect('Silver hair and black tails. '.repeat(60).startsWith(long)).toBe(true);
    });
});

// Live, 2026-12-09 (Snapshot 130): a 6,662-character prompt was cut at Alibaba's 5,000 from its end,
// so its third in-frame Character (from character 5,006) and its art style never reached the model.
describe('Snapshot: the image prompt fits the hosts', () => {
    const character = (name: string, appearance: string, referenceImage: number) => ({ name, appearance, referenceImage });
    const prompt = (appearances: string[], player?: string) =>
        snapshotImagePrompt({
            identityName: 'Rin',
            ...(player === undefined ? {} : { identityLook: player, identityInFrame: true, identityReferenceImage: 1 }),
            scene: 'You lie under the blanket; beyond the gate three women back away down the lane.',
            imageStyle: 'anime',
            inFrame: appearances.map((appearance, index) => character(`Guest ${index + 1}`, appearance, index + (player === undefined ? 1 : 2))),
            pictureRating: '16+',
        });
    const long = 'tall and curvy with cherry-red hair in loose waves and a gold-trimmed gown '.repeat(25).trim();

    it('shortens the Appearances, each at a word, so everyone in frame and the art style stay in', () => {
        const text = prompt([long, long, 'Short and plain.']);
        expect(text.length).toBeLessThanOrEqual(SNAPSHOT_IMAGE_PROMPT_MAX);
        for (const name of ['Guest 1', 'Guest 2', 'Guest 3']) expect(text).toContain(`- ${name}, the same person as in reference image`);
        expect(text).toContain('Appearance: Short and plain.');
        expect(text).toContain('Art style: anime.');
        expect(text.endsWith('Only fictional adults. No text, no captions, no watermark.')).toBe(true);
        const kept = text.split('\n').find((line) => line.startsWith('- Guest 1'))!.split('Appearance: ')[1];
        expect(long.startsWith(kept)).toBe(true);
        expect(long.charAt(kept.length)).toBe(' ');
    });

    it("fits the player's look in with three long Appearances, keeping the art style", () => {
        const look = 'Silver-white hair, amber eyes, black-tipped fox ears, nine ink-black tails with snowy white tips. '.repeat(10).trim();
        const text = prompt([long, long, long], look);
        expect(text.length).toBeLessThanOrEqual(SNAPSHOT_IMAGE_PROMPT_MAX);
        expect(text).toContain('- Rin, the character the user plays, the same person as in reference image 1');
        expect(text).toContain('Silver-white hair, amber eyes');
        for (const name of ['Guest 1', 'Guest 2', 'Guest 3']) expect(text).toContain(`- ${name}, the same person as in reference image`);
        expect(text.endsWith('Art style: anime.\nOnly fictional adults. No text, no captions, no watermark.')).toBe(true);
    });

    it('leaves a prompt that fits as it is', () => {
        const text = prompt(['Tall, red hair.', 'Short, pink hair.']);
        expect(text).toContain('Appearance: Tall, red hair.');
        expect(text).toContain('Appearance: Short, pink hair.');
    });
});

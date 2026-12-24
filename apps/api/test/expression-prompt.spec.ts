import { EXPRESSION_LOOKS, expressionPrompt, outfitExpressionPrompt } from '../src/manager/expression/prompt.js';
import { EXPRESSION_EMOTIONS } from '../src/model/story/emotion.js';

const MIRA = { name: 'Mira', appearance: 'Tall, grey-green eyes, black hair tied back, a faint scar through one eyebrow.' };

// .scratch/expressions/spec.md, "The drawing prompt", as .scratch/stage-pictures/spec.md changed it.
describe('Expression drawing prompt', () => {
    it.each(EXPRESSION_EMOTIONS)('for %s, holds its description and the Character, keeps the figure upright, and changes only the face and the arms and hands', (emotion) => {
        const prompt = expressionPrompt(MIRA, emotion);

        expect(prompt).toContain(EXPRESSION_LOOKS[emotion]);
        expect(prompt).toContain('Mira');
        expect(prompt).toContain(MIRA.appearance);
        expect(prompt).toContain('adult');
        expect(prompt).toContain('Keep the same person, face shape, hair, body, every feature of the character, outfit, art style and full-body framing');
        expect(prompt).not.toContain('Do not change, remove or add any clothing');
        expect(prompt).toContain('standing upright in a natural, relaxed, well-balanced pose, with the legs and feet as in the picture');
        expect(prompt).toContain('Change only the facial expression and the arms and hands');
        // A plain background, for the cut-out to take away.
        expect(prompt).toContain('Plain flat background');
    });

    it('gives every emotion a description of its own', () => {
        const looks = EXPRESSION_EMOTIONS.map((emotion) => EXPRESSION_LOOKS[emotion]);
        expect(new Set(looks).size).toBe(EXPRESSION_EMOTIONS.length);
        // Each names one gesture of the arms and hands, after the face.
        for (const look of looks) expect(look).toMatch(/; .*(hand|arms|finger)/);
        // No vague whole-body bending, which drew odd poses.
        for (const look of looks) expect(look).not.toMatch(/leaning|shoulders hunched|slumped/);
    });

    it('puts the edit before the Appearance, so a prompt cut to the model\'s limit keeps the edit', () => {
        const prompt = expressionPrompt({ name: 'Mira', appearance: 'x'.repeat(5_000) }, 'joy');
        expect(prompt.indexOf(EXPRESSION_LOOKS.joy)).toBeLessThan(prompt.indexOf('x'.repeat(100)));
        expect(prompt.indexOf(EXPRESSION_LOOKS.joy)).toBeLessThan(1_000);
    });

    it('keeps the original wording and the whole Appearance, clothing included, for ordinary Expressions', () => {
        const isolde = {
            name: 'Isolde',
            appearance: 'Tall, very long navy-blue hair in a high ponytail. A calm oval face with sapphire-blue eyes. She wears white-gold ceremonial armour with pauldrons and a long skirt. A slim sword hangs at her hip.',
        };
        expect(expressionPrompt(isolde, 'smug')).toBe(
            `Edit this picture of Isolde, an adult. Keep the same person, face shape, hair, body, every feature of the character, outfit, art style and full-body framing. ` +
                'Keep the figure standing upright in a natural, relaxed, well-balanced pose, with the legs and feet as in the picture. ' +
                `Change only the facial expression and the arms and hands, to show: ${EXPRESSION_LOOKS.smug}. Natural, anatomically correct hands. ` +
                'Plain flat background in the same colour. No text, no watermark, no other people.\n' +
                `Appearance to keep: ${isolde.appearance}`,
        );
    });

    it('uses the outfit-keeping wording and only the person\'s part of the Appearance for a feeling in a drawn outfit', () => {
        const prompt = outfitExpressionPrompt(
            {
                name: 'Isolde',
                appearance:
                    'Tall, very long navy-blue hair in a high ponytail. A calm oval face with sapphire-blue eyes. She wears white-gold ceremonial armour with pauldrons and a long skirt. A slim sword hangs at her hip. Signature prop: a silver lance.',
            },
            'smug',
        );
        expect(prompt).toContain('the outfit exactly as shown in the picture, art style and full-body framing');
        expect(prompt).toContain('Do not change, remove or add any clothing');
        expect(prompt).toContain('Appearance to keep: Tall, very long navy-blue hair in a high ponytail. A calm oval face with sapphire-blue eyes.');
        expect(prompt).not.toContain('ceremonial armour');
        expect(prompt).not.toContain('skirt');
        expect(prompt).not.toContain('sword');
        expect(prompt).not.toContain('silver lance');
        expect(prompt).not.toContain('Signature prop');
    });

    it('still names an adult when the Character has no name', () => {
        expect(expressionPrompt({ name: ' ', appearance: 'Short.' }, 'fear')).toContain('this adult character');
    });
});

import { parseReply, releasedText, withoutLeakedThinking } from '../src/manager/chat/turn/reply-parser.js';

/**
 * A play model's leaked thinking tag (seen live on 2026-11-30, GLM-5.3 Flash Uncensored on
 * NanoGPT): the reply ends at `</think>`, and an opening `<think>` block is dropped.
 */

const CAST = [
    { id: 1, name: 'June' },
    { id: 2, name: 'Cecile' },
];

describe('A leaked thinking tag', () => {
    it('ends the reply at the first </think>', () => {
        expect(withoutLeakedThinking('June closes the ledger.\n\n@Cecile: I will just stand here.</think>เธอนั่งลง')).toBe('June closes the ledger.\n\n@Cecile: I will just stand here.');
    });

    it('drops an opening <think> block, and leaves nothing while it is still open', () => {
        expect(withoutLeakedThinking('<think>plan the scene</think>\n\nJune smiles.')).toBe('June smiles.');
        expect(withoutLeakedThinking('<think>still planning')).toBe('');
    });

    it('leaves a reply without one as it is', () => {
        expect(withoutLeakedThinking('June smiles. 3 < 4, she thinks.')).toBe('June smiles. 3 < 4, she thinks.');
    });

    it('is cut from the stored reply, so no part carries what came after it', () => {
        const parsed = parseReply('June closes the ledger.\n\n@June: One page.</think>\n@Cecile: เดี๋ยวก่อน', CAST, 'Rin');
        expect(parsed.parts.map((part) => part.text).join('\n')).not.toMatch(/think|เดี๋ยว/);
        expect(parsed.parts.at(-1)).toMatchObject({ text: 'One page.' });
    });

    it('never shows in a reply still arriving, not even half arrived', () => {
        expect(releasedText('June smiles.\n</thi', 'Rin').text).not.toContain('<');
        expect(releasedText('June smiles.\nShe waits.</think>ภาษาไทย', 'Rin').text).not.toMatch(/think|ภาษา/);
    });

    it('stays in an Opening or an edit the user wrote, which have no guard', () => {
        const parsed = parseReply('The sign says </think>.', CAST, 'Rin', { guard: false });
        expect(parsed.parts[0].text).toContain('</think>');
    });
});

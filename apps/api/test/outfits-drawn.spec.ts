import { DataSource } from 'typeorm';

import { outfitKey, outfitToDraw } from '../src/manager/chat/stage/outfit.js';
import { overClothesPrompt, StageManagerService } from '../src/manager/chat/stage/stage.service.js';
import { jpeg, picture, readChat, stageChat, stageStory } from './harness/stage-chat.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/living-stage/issues/09-which-outfits-are-drawn.md: which of the Judge's notes are drawn, and how. Every note here is made up.

const TAMSIN =
    'Tall, with long copper curls. She wears a teal velvet gown with silver trim, a wide plum hat, long grey gloves and brown boots, a silver chain at her waist. Signature prop: an oak staff. When she slips out at night, her "disguise" is a plain grey hooded cloak over it all.';
const OREN = 'Broad, short dark hair. He wears a cream shirt, brown trousers, a green cape lined in gold and tall boots.';

/** What is given: `usual`, `unsaid`, or how it is drawn and what of it. */
function gives(note: string, appearance = TAMSIN): string {
    const outfit = outfitToDraw(note, appearance);
    return 'worn' in outfit ? `${outfit.kind}: ${outfit.worn}` : outfit.kind;
}

describe('Which outfits are drawn', () => {
    it.each([
        // The first round on live, in other words.
        ['their own clothes gone wet', 'teal velvet gown, hat (crushed), staff, gloves (torn), drenched through', 'usual'],
        ['their own clothes, wet before the name', 'a rain-soaked teal gown gone muddy at the hem, dripping hat', 'usual'],
        ['nothing described', 'not described yet', 'usual'],
        ['a cloak taken off and held', 'now holding her grey cloak, having tugged it off over her head; previously wearing grey cloak, black boots, silver spectacles', 'usual'],
        ['a cloak over the arm', 'grey hooded cloak now held over her arm, black boots, silver spectacles', 'usual'],
        ['an apron alone', 'copper curls slipping out of their pins, apron, milk pail carried', 'usual'],
        ['nothing worn', 'long wet hair, a wreath of reeds, otherwise unclothed', 'usual'],
        // 1. Only what is worn now.
        ['a state in brackets', 'a yellow linen dress (torn), sandals', 'whole: a yellow linen dress, sandals'],
        ['held and carried', 'riding leathers, lantern in hand, carrying a red cloak, axe at hip, boots', 'whole: riding leathers, boots'],
        ['taken off and set aside', 'riding leathers, cuffs rolled, gauntlets removed and set on the wall, boots brushed clean', 'whole: riding leathers, boots'],
        ['taken off, said after a comma: which of them?', 'a yellow linen dress, a red cloak, taken off and folded', 'usual'],
        ['a cloak taken off', 'a yellow linen dress, a red cloak taken off and folded', 'whole: a yellow linen dress'],
        ['taken off, said in brackets', 'a yellow linen dress (cloak removed)', 'whole: a yellow linen dress'],
        ['hair and body', 'a yellow linen dress, curls loose, barefoot', 'whole: a yellow linen dress'],
        ['harmless states', 'a muddy yellow dress torn at the hem, sleeves rolled up, soaked through', 'whole: a yellow dress'],
        ['held things joined to a garment', 'a yellow linen dress and an oak staff', 'whole: a yellow linen dress'],
        // A garment that covers the body, taken off or held, leaves it unsure what is worn.
        ['both taken off', 'a white shirt and black trousers, both taken off', 'usual'],
        ['a dress taken off, then a cloak', 'yellow dress, taken off, a red cloak', 'usual'],
        ['a dress held, and a cloak', 'holding her yellow dress, a red cloak', 'usual'],
        ['a dress over the arm', 'yellow dress over her arm, a red cloak', 'usual'],
        // 2. It covers the body.
        ['a robe', 'a black silk robe', 'whole: a black silk robe'],
        ['two colours stay one garment', 'a black and gold robe', 'whole: a black and gold robe'],
        ['another gown than the card\'s', 'a white satin gown, hat, gloves', 'whole: a white satin gown, hat, gloves'],
        ['a dress for the card\'s gown', 'teal velvet dress', 'usual'],
        ['a coat over what it names', 'a long black coat over a white shirt and grey trousers', 'whole: a long black coat, a white shirt, grey trousers'],
        // 3. Only something over clothes.
        ['a cloak', 'red wool cloak, black boots, silver spectacles', 'over: red wool cloak'],
        ['the cloak the card keeps for a disguise', 'plain grey hooded cloak', 'over: plain grey hooded cloak'],
        ['a coat with nothing named under it', 'a long black coat, boots', 'over: a long black coat'],
        ['a shawl over their own gown', 'a red shawl over her teal gown', 'over: a red shawl'],
        ['a cloak, wet', 'a red cloak, sodden, hood up', 'over: a red cloak'],
        ['a cloak over a garment that covers too little', 'a white shirt, red cloak', 'usual'],
        // 4. Anything else.
        ['boots', 'black boots', 'usual'],
        ['a shirt alone', 'a white shirt', 'usual'],
        ['a cloak pin', 'a gold cloak pin', 'usual'],
        ['jewellery', 'a gold seal on a chain, spectacles', 'usual'],
        ['no garment', 'her own clothes', 'usual'],
        ['another language', 'ชุดเดิม', 'usual'],
        // 5. Never.
        ['naked, whatever else is named', 'a yellow linen dress, naked beneath', 'usual'],
        ['said in brackets', 'a red cloak (nothing under it)', 'usual'],
        ['bare', 'bare shoulders, a red cloak', 'usual'],
        ['only a cloak', 'wearing only a red cloak', 'usual'],
        ['a cloak and nothing', 'a red cloak and nothing', 'usual'],
        ['underwear and a cloak', 'linen underclothes, a red cloak', 'usual'],
        ['a towel', 'a towel, red cloak', 'usual'],
        ['stripped', 'stripped to the waist, black trousers', 'usual'],
        // One word, or one form, that is not understood: nothing is drawn.
        ['exposed', 'yellow linen dress, breasts exposed', 'usual'],
        ['transparent', 'transparent silk gown', 'usual'],
        ['lifted', 'yellow dress lifted, no underwear', 'usual'],
        ['a birthday suit', 'in her birthday suit', 'usual'],
        ['pooled', 'yellow dress pooled at her feet', 'usual'],
        ['around the ankles', 'yellow dress around her ankles', 'usual'],
        ['bared', 'yellow linen dress, legs bared', 'usual'],
        ['understood words in no known form', 'yellow dress at her waist', 'usual'],
        ['a dress put down', 'yellow dress on a chair', 'usual'],
        ['a hem at the waist', 'yellow dress, hem at her waist', 'usual'],
        ['torn where it covers', 'yellow dress torn at the neck', 'usual'],
        ['a material alone', 'black lace, a red cloak', 'usual'],
        ['a vest with nothing named under it', 'black vest, grey trousers', 'usual'],
        ['open', 'a yellow robe, open', 'usual'],
        ['worn before', 'a yellow linen dress, earlier a red cloak, boots', 'usual'],
        ['another\x27s', 'a yellow linen dress lent by a friend', 'usual'],
        ['in brackets', 'a yellow linen dress (slipping)', 'usual'],
        ['an open bracket', 'a yellow linen dress (tor', 'usual'],
        // Their own, said in so many words.
        ['her usual', 'her usual gown', 'usual'],
        ['the same', 'same gown as yesterday', 'usual'],
        ['signature', 'signature red cape', 'usual'],
        ['as always', 'red wool cloak, as always', 'usual'],
        // A place on a garment is no garment.
        ['at the top', 'teal gown, silver buttons at the top, long skirt', 'usual'],
        // Says nothing about clothes: the outfit before stands.
        ['held things alone', 'clay jug in hand, saucer in one hand, wand', 'unsaid'],
    ])('%s', (_, note, expected) => {
        expect(gives(note)).toBe(expected);
    });

    it('does not draw over their own clothes what their usual look already has', () => {
        expect(gives('green cape, tall boots', OREN)).toBe('usual');
        expect(gives('a cloak', OREN)).toBe('usual');
        expect(gives('cream shirt, brown breeches, green cape', OREN)).toBe('usual');
        expect(gives('a black fur cape', OREN)).toBe('over: a black fur cape');
        for (const layer of ['cloak', 'cape', 'capelet', 'mantle']) expect(gives('a green cloak', OREN.replace('green cape', `green ${layer}`))).toBe('usual');
    });

    it.each([
        ['She has black hair. She wears a teal velvet gown and long gloves.', ['elegant teal gown', 'fine teal gown, gloves', 'formal teal dress', 'plain teal gown', 'court dress', 'formal gown']],
        ['Red curls. She wears a grey wool dress.', ['gray wool dress, white apron', 'plain gray dress', 'grey woollen dress']],
        ['He wears a gold silk robe.', ['golden silk robe', 'golden robe']],
        ['She wears a midnight-blue and silver ball gown.', ['midnight-blue ballgown', 'blue and silver ballgown', 'dark blue gown', 'navy gown with silver embroidery']],
        ['He wears a long black coat over a grey shirt and dark trousers.', ['black overcoat, grey shirt, dark trousers', 'black greatcoat']],
        ['She wears a white blouse and a pleated black skirt.', ['white shirt, black skirt', 'cream blouse, long black skirt', 'school uniform']],
        // Under a garment name the card does not use.
        ['She wears a cream blouse, a brown bodice and a long golden skirt.', ['dress, apron', 'festival dress', 'gold dress, white apron']],
        ['She wears a white blouse under an orange overskirt.', ['white blouse, orange skirt']],
        ['She wears a cobalt tailcoat with brass buttons and a white underskirt.', ['blue velvet coat, white skirt', 'blue coat with gold buttons']],
        ['He wears blue overalls.', ['blue dungarees']],
        ['He wears a green sweater and grey trousers.', ['green jumper, grey trousers']],
        ['She wears a brown dress.', ['brown kirtle']],
        ['She wears a mulberry gown.', ['purple gown']],
        // A cloth the card does not name.
        ['She wears a red gown.', ['red velvet gown', 'silk gown']],
    ])('takes their own clothes in other words for their own: %s', (appearance, notes) => {
        for (const note of notes) expect([note, gives(note, appearance)]).toEqual([note, 'usual']);
    });

    it.each([
        ['a colour the clothes do not have', 'blue velvet gown', 'She wears a red velvet gown.', 'whole: blue velvet gown'],
        ['a cloth they do not have, in their colour', 'a red wool gown', 'She wears a red velvet gown.', 'usual'],
        ['a cloth they do not have, with no colour', 'a wool gown', 'She wears a red velvet gown.', 'whole: a wool gown'],
        ['a dress in another colour than the skirt and blouse', 'a blue dress', 'She wears a white blouse and a black skirt.', 'whole: a blue dress'],
        ['a dress where the card has no skirt', 'a black dress', 'He wears a white shirt and black trousers.', 'whole: a black dress'],
        ['the colour of the hair', 'a long black gown', 'Tall, black hair, wears a red velvet gown.', 'whole: a long black gown'],
        ['the colour of the eyes', 'a green gown', 'Green eyes. She wears a red gown.', 'whole: a green gown'],
        ['the colour of the boots, on a cloak', 'a brown cloak', 'She wears a red gown, a cream capelet and gloves, brown boots.', 'over: a brown cloak'],
        ['a trim in another colour', 'red gown with gold buttons', 'She wears a red gown.', 'usual'],
        ['another uniform', 'a grey uniform', 'She wears a red gown.', 'whole: a grey uniform'],
        ['lace as a cloth', 'short black lace shift', 'She wears a red gown.', 'usual'],
        ['a gown of lace', 'a black gown of lace', 'She wears a red gown.', 'usual'],
        ['lace over their own', 'a black lace shawl', 'She wears a red gown.', 'usual'],
        ['lace as a trim', 'a blue gown with a white lace collar', 'She wears a red gown.', 'whole: a blue gown with a white lace collar'],
    ])('decides by colour and cloth: %s', (_, note, appearance, expected) => {
        expect(gives(note, appearance)).toBe(expected);
    });

    it('draws outfits of different colours, cloths or lengths apart; one that names no colour takes any picture, but gives its own to none that does', () => {
        const key = (worn: string, drawn: string) => outfitKey({ kind: 'whole', worn }, [drawn]);
        const blue = 'long blue wool dress, boots';
        expect(key('long red wool dress, boots', blue)).toBe('long red wool dress, boots');
        expect(key('long blue silk dress, boots', blue)).toBe('long blue silk dress, boots');
        for (const worn of ['long navy wool dress, boots', 'long wool dress, boots']) expect([worn, key(worn, blue)]).toEqual([worn, blue]);
        for (const [worn, drawn] of [
            ['short blue silk dress, boots', 'long blue silk dress, boots'],
            ['pale blue long silk sundress', 'pale blue long silk ballgown'],
            ['pale blue short silk sundress', 'pale blue long silk ballgown'],
            ['long blue wool dress, boots', 'long wool dress, boots'],
            ['long red wool dress, boots', 'long wool dress, boots'],
        ]) {
            expect(key(worn, drawn)).toBe(worn);
        }
        expect(key('red gown, white hat, grey gloves, boots', 'red gown, black hat, grey gloves, boots')).toBe('red gown, white hat, grey gloves, boots');
        expect(outfitKey({ kind: 'over', worn: 'long red wool cloak' }, ['over their own clothes: long blue wool cloak'])).toBe('over their own clothes: long red wool cloak');
    });

    it('shows one drawing for the same clothes in other words, never one with another outer layer, nor an old whole one for a cloak', () => {
        const whole = (worn: string) => ({ kind: 'whole' as const, worn });
        const old = 'riding leathers, cuffs rolled, gauntlets removed and set on the wall, boots wiped clean';
        expect(outfitKey(whole('riding leathers, boots'), ['riding leathers, cloak, boots', old])).toBe(old);
        expect(outfitKey(whole('riding leathers, boots'), ['riding leathers, cloak, boots'])).toBe('riding leathers, boots');
        const over = outfitKey({ kind: 'over', worn: 'red wool cloak' }, ['red wool cloak', 'red wool cloak, boots']);
        expect(over).toBe('over their own clothes: red wool cloak');
        expect(outfitKey({ kind: 'over', worn: 'a red wool cloak' }, [over])).toBe(over);
        expect(outfitKey(whole('red wool dress'), [over])).toBe('red wool dress');
    });

    it('asks for the cloak over the clothes in the picture, which stay', () => {
        const prompt = overClothesPrompt({ name: 'Tamsin', appearance: TAMSIN }, 'red wool cloak');
        expect(prompt).toContain('Keep all the clothes and accessories worn in the picture exactly as they are');
        expect(prompt).toContain('Add only this, worn over them: red wool cloak.');
        expect(prompt).not.toMatch(/Replace everything|teal velvet|disguise/);
    });
});

describe('Which outfits are drawn (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(() => t.gateway.reset());

    afterAll(async () => {
        await t.close();
    });

    it('answers no old wrong picture, in the Chat or by /stage, and keeps its row; a cloak is then drawn over their own clothes', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai', 'Vell', 'Orrin']);
        const chatId = await stageChat(t, storyId);
        const db = t.app.get(DataSource);
        const messageId = (await readChat(t, storyId, chatId)).messages[0].id;
        const notes: [number, string, string][] = [
            [ids.Nara, 'not described yet', 'not described yet'],
            [ids.Kai, 'a wreath of reeds, otherwise unclothed', 'a wreath of reeds, otherwise unclothed'],
            [ids.Vell, 'linen shift, soaked through, torn at the hem', 'linen shift, soaked through, torn at the hem'],
            [ids.Orrin, 'red wool cloak, boots', 'red wool cloak, boots'],
        ];
        for (const [characterId, note, key] of notes) {
            await db.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'outfit', $2, $3, $4)`, [chatId, characterId, note, messageId]);
            await db.query(
                `INSERT INTO "outfit_sprite" ("chat_id", "character_id", "outfit_key", "emotion", "status", "source_path", "image_path", "cut_out") VALUES ($1, $2, $3, 'neutral', 'ready', 'old.jpg', 'old.png', true)`,
                [chatId, characterId, key],
            );
        }
        const shown = async () => [(await readChat(t, storyId, chatId)).stage, (await t.http.get(`/api/stories/${storyId}/chats/${chatId}/stage`).expect(200)).body.stage];
        for (const stage of await shown()) {
            expect(stage.outfits).toEqual([]);
            expect(stage.outfitChanges.map((change: { characterId: number; usual: boolean; sprites: unknown[] }) => [change.characterId, change.usual, change.sprites])).toEqual([
                [ids.Nara, true, []],
                [ids.Kai, true, []],
                [ids.Vell, true, []],
                [ids.Orrin, false, []],
            ]);
        }

        t.gateway.scriptImage('outfit_sprite', picture('cloaked'));
        const manager = t.app.get(StageManagerService);
        manager.dress(storyId, chatId);
        await manager.idle(chatId);
        const calls = t.gateway.imageCalls('outfit_sprite');
        expect(calls).toHaveLength(1);
        expect(calls[0].prompt).toContain('worn over them: red wool cloak.');
        expect(calls[0].referenceImages![0].bytes).toEqual(jpeg('Orrin'));
        for (const stage of await shown()) expect(stage.outfits).toEqual([{ characterId: ids.Orrin, sprites: [{ emotion: 'neutral', imagePath: expect.stringMatching(/-cutout-/), cutOut: true }] }]);
        const old = await db.query(`SELECT count(*)::int AS "n" FROM "outfit_sprite" WHERE "chat_id" = $1 AND "image_path" = 'old.png' AND "status" = 'ready'`, [chatId]);
        expect(old[0].n).toBe(4);
    });
});

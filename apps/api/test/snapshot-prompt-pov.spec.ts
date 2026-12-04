import { snapshotPromptMessages, SnapshotPromptInput } from '../src/manager/snapshot/prompt.js';
import { Pov } from '../src/model/story/entities/story.entity.js';

// The Snapshot prompt is shown to the player before it is drawn, so its scene speaks in the Story's
// own person: a second-person Story reads "You stand…", never "I stand…". The camera is the
// player's eyes whatever the person.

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

    it('keeps the camera at the player\'s eyes without calling it "first person"', () => {
        const second = rules(Pov.Second);
        expect(second).toContain("- Point of view: the camera is Ash's eyes.");
        expect(second).not.toContain('First person:');
    });
});

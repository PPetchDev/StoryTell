import { describe, expect, it } from 'vitest';

import { moveTargets } from '../lib/chapters';

const SCENES = ['Arrival', 'The feast', 'The hunt', 'The ball', 'What sleeps below'].map((name, i) => ({ id: i + 1, name }));
const played = (...names: string[]) => names.map((sceneName) => ({ sceneName }));
const labels = (current: number | null, ...names: string[]) => moveTargets(SCENES, current, played(...names)).map((one) => one.label);

describe('where Move on may go', () => {
    it('names the Scenes played, and the others only by how far they are', () => {
        expect(labels(2, 'Arrival')).toEqual(['Arrival', 'The next Scene, not reached yet', '2 Scenes ahead, not reached yet', '3 Scenes ahead, not reached yet']);
    });

    it('a Scene passed over stays unnamed, one come back from keeps its name', () => {
        expect(labels(4, 'Arrival')).toEqual(['Arrival', '2 Scenes back, not reached yet', '1 Scene back, not reached yet', 'The next Scene, not reached yet']);
        expect(labels(2, 'Arrival', 'The feast', 'The ball')).toEqual(['Arrival', 'The next Scene, not reached yet', 'The ball', '3 Scenes ahead, not reached yet']);
    });

    it('in free play counts from the last Scene played, or from the start; a Chapter of free play is no Scene', () => {
        expect(labels(null, 'Arrival', 'The feast', 'Free play')).toEqual(['Arrival', 'The feast', 'The next Scene, not reached yet', '2 Scenes ahead, not reached yet', '3 Scenes ahead, not reached yet']);
        expect(labels(null)[0]).toBe('The next Scene, not reached yet');
    });

    it('still leads to every Scene but the current one, in order', () => {
        expect(moveTargets(SCENES, 3, []).map((one) => one.id)).toEqual([1, 2, 4, 5]);
    });

    it('does not give away the new name of a Scene renamed since it was played', () => {
        expect(labels(2, 'The old arrival')[0]).toBe('1 Scene back, not reached yet');
    });
});

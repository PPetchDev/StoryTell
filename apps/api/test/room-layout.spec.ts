import { stageKey } from '../src/manager/chat/stage/stage.service.js';
import { formatRoomsErrors, parseMapSection, parseRoomsText, placeKey, ROOM_PIECES, roomProblems } from '../src/model/stage/room-layout.js';
import type { PlaceRoom, RoomsTextPlace } from '../src/model/stage/room-layout.js';

// Map step 2b (brief section 4): a Place's room layout, its rules, and Mio's `# Rooms` text.

const empty = (): PlaceRoom => ({ pieces: [], doors: [] });
const messages = (room: PlaceRoom) => roomProblems(room).map((problem) => problem.message);

describe('Room layout rules', () => {
    it('takes a bare floor, and the brief example room', () => {
        expect(roomProblems(empty())).toEqual([]);
        expect(
            roomProblems({
                pieces: [
                    { piece: 'bench', col: 3, row: 6, w: 2, h: 1 },
                    { piece: 'barrel', col: 11, row: 5, w: 1, h: 1 },
                    { piece: 'tree', col: 1, row: 12, w: 2, h: 2 },
                    { piece: 'carpet-runner', col: 7, row: 2, w: 1, h: 3 },
                ],
                doors: [
                    { col: 6, row: 0, w: 2, h: 1, toPlaceId: 1 },
                    { col: 14, row: 8, w: 1, h: 2, toPlaceId: 2 },
                    { col: 6, row: 17, w: 2, h: 1, toPlaceId: 3 },
                ],
            }),
        ).toEqual([]);
    });

    it('has the 29 pieces of the set, two of them walkable', () => {
        expect(Object.keys(ROOM_PIECES)).toHaveLength(29);
        expect(Object.entries(ROOM_PIECES).filter(([, kind]) => kind.walkable).map(([name]) => name)).toEqual(['carpet-runner', 'flower-patch']);
    });

    it.each([
        ['a door off the edge', { col: 6, row: 3, w: 2, h: 1, toPlaceId: 1 }, 'is not on an edge'],
        ['a door of the wrong shape', { col: 6, row: 0, w: 1, h: 1, toPlaceId: 1 }, 'a door is 2x1 on the top or bottom edge'],
        ['a 1x2 door on the top edge', { col: 6, row: 0, w: 1, h: 2, toPlaceId: 1 }, 'is not on an edge'],
        ['a door in a corner', { col: 0, row: 0, w: 2, h: 1, toPlaceId: 1 }, 'is in a corner'],
        ['a door running out of the room', { col: 14, row: 0, w: 2, h: 1, toPlaceId: 1 }, 'runs out of the room'],
    ])('refuses %s', (_, door, words) => {
        expect(messages({ pieces: [], doors: [door] }).join('\n')).toContain(words);
    });

    it('refuses touching doors and a fifth door on one edge, and takes doors one tile apart', () => {
        expect(messages({ pieces: [], doors: [{ col: 2, row: 0, w: 2, h: 1, toPlaceId: 1 }, { col: 5, row: 0, w: 2, h: 1, toPlaceId: 2 }] })).toEqual([]);
        expect(messages({ pieces: [], doors: [{ col: 2, row: 0, w: 2, h: 1, toPlaceId: 1 }, { col: 4, row: 0, w: 2, h: 1, toPlaceId: 2 }] }).join('\n')).toContain('touches the door before it');
        const five = [1, 4, 7, 10, 12].map((col, index) => ({ col, row: 17, w: 2, h: 1, toPlaceId: index + 1 }));
        expect(messages({ pieces: [], doors: five }).join('\n')).toContain('The bottom edge has 5 doors; an edge has at most 4.');
    });

    it.each([
        ['a piece not in the set', { piece: 'sofa', col: 3, row: 3, w: 2, h: 1 }, '"sofa" is not a piece of the set.'],
        ['a piece at the wrong size', { piece: 'bed', col: 3, row: 3, w: 2, h: 1 }, 'A bed is 1x2, not 2x1.'],
        ['a piece out of the room', { piece: 'table', col: 14, row: 3, w: 2, h: 1 }, 'runs out of the room'],
        ['a piece on a door', { piece: 'chair', col: 7, row: 0, w: 1, h: 1 }, 'covers a door'],
        ['a piece on a doorstep', { piece: 'chair', col: 7, row: 1, w: 1, h: 1 }, "stands on a door's doorstep"],
    ])('refuses %s', (_, piece, words) => {
        expect(messages({ pieces: [piece], doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: 1 }] }).join('\n')).toContain(words);
    });

    it('refuses pieces on each other, but a walkable piece leaves its tiles free', () => {
        expect(messages({ pieces: [{ piece: 'table', col: 3, row: 3, w: 2, h: 1 }, { piece: 'chair', col: 4, row: 3, w: 1, h: 1 }], doors: [] }).join('\n')).toContain(
            'The chair at 4,3 overlaps the table at 3,3.',
        );
        // A carpet across the whole room would cut nothing off: it is walked over.
        const carpets = Array.from({ length: 6 }, (_, index) => ({ piece: 'carpet-runner', col: 7, row: index * 3, w: 1, h: 3 }));
        expect(messages({ pieces: carpets, doors: [] })).toEqual([]);
    });

    it('refuses a room under 60% free, a sealed corner, and too many pieces or doors', () => {
        const trees = [0, 2, 4, 6].flatMap((row) => [0, 2, 4, 6, 8, 10, 12].map((col) => ({ piece: 'tree', col, row, w: 2, h: 2 })));
        expect(trees).toHaveLength(28);
        expect(messages({ pieces: trees, doors: [] }).join('\n')).toContain('Only 158 of the 270 tiles are free; keep at least 162 (60%) free.');

        const sealed = messages({ pieces: [{ piece: 'chair', col: 1, row: 0, w: 1, h: 1 }, { piece: 'chair', col: 0, row: 1, w: 1, h: 1 }], doors: [] });
        expect(sealed).toEqual(["1 free tile can't be reached from the rest (first at 0,0); every free tile and doorstep must connect."]);

        const chairs = Array.from({ length: 31 }, (_, index) => ({ piece: 'chair', col: (index % 7) * 2, row: Math.floor(index / 7) * 2 + 2, w: 1, h: 1 }));
        expect(messages({ pieces: chairs, doors: [] })).toContain('A room has at most 30 pieces; this one has 31.');
    });

    it("keys a place as the stage does, so a Place's key matches play's", () => {
        for (const name of ["Rin's  café by the Forest gate", '  THE Moonwood ', 'ห้อง\tของ  โอดีล', 'x'.repeat(250)]) expect(placeKey(name)).toBe(stageKey(name));
    });
});

const MAP = `# Map (REQUESTS #45, laid out by Mio)

- Lunareth's forest gate: x 61, y 51, floor grass; connects to Lunareth market street, Rin's café by the forest gate, The Moonwood
- Lunareth market street: x 55, y 34, floor stone; connects to Lunareth's forest gate
- Rin's café by the forest gate: x 75, y 52, floor wood; connects to Lunareth's forest gate
- The Moonwood: x 60, y 70, floor grass; connects to Lunareth's forest gate
`;

const GATE = `## Lunareth's forest gate
- piece: bench 3,6 2x1
- piece: barrel 11,5 1x1
- piece: tree 1,12 2x2
- piece: carpet-runner 7,2 1x3
- door: 6,0 2x1 -> Lunareth market street
- door: 14,8 1x2 -> Rin's café by the forest gate
- door: 6,17 2x1 -> The Moonwood
`;

const INTRO = `# Rooms

Room 15 columns x 18 rows. Column 0 is the left edge, column 14 the right edge; row 0 is the top edge, row 17 the bottom edge.
`;

// The Story's Places: positions as the Map has them, but for the café, which the Story has not placed.
const PLACES: RoomsTextPlace[] = [
    { id: 11, name: "Lunareth's forest gate", x: 61, y: 51 },
    { id: 12, name: 'Lunareth market street', x: 55, y: 34 },
    { id: 13, name: "Rin's café by the forest gate", x: null, y: null },
    { id: 14, name: 'The Moonwood', x: 60, y: 70 },
];

const text = (...blocks: string[]) => [MAP, INTRO, ...blocks, '# Notes\n\nNot read.\n'].join('\n');

describe("Mio's # Rooms text", () => {
    it('reads the Map lines', () => {
        const { entries, errors } = parseMapSection(MAP);
        expect(errors).toEqual([]);
        expect(entries[0]).toEqual({
            name: "Lunareth's forest gate",
            x: 61,
            y: 51,
            connects: ['Lunareth market street', "Rin's café by the forest gate", 'The Moonwood'],
            line: 3,
        });
    });

    it('reads the brief example into a room, doors by Place id; a Place with no block is left alone', () => {
        const { rooms, errors } = parseRoomsText(text(GATE), PLACES);
        expect(errors).toEqual([]);
        expect(rooms).toEqual([
            {
                placeId: 11,
                place: "Lunareth's forest gate",
                line: 12,
                room: {
                    pieces: [
                        { piece: 'bench', col: 3, row: 6, w: 2, h: 1 },
                        { piece: 'barrel', col: 11, row: 5, w: 1, h: 1 },
                        { piece: 'tree', col: 1, row: 12, w: 2, h: 2 },
                        { piece: 'carpet-runner', col: 7, row: 2, w: 1, h: 3 },
                    ],
                    doors: [
                        { col: 6, row: 0, w: 2, h: 1, toPlaceId: 12 },
                        { col: 14, row: 8, w: 1, h: 2, toPlaceId: 13 },
                        { col: 6, row: 17, w: 2, h: 1, toPlaceId: 14 },
                    ],
                },
            },
        ]);
    });

    it('lists every broken rule with its Place and line, and leaves those rooms out', () => {
        const broken = `## Lunareth's forest gate
- piece: sofa 3,6 2x1
- piece: bench 3,6 2x1
- piece: chair 6,1 1x1
- door: 6,17 2x1 -> Lunareth market street
- door: 14,8 1x2 -> The Moonwood
a note
`;
        const market = `## Lunareth market street
- door: 6,17 2x1 -> Lunareth's forest gate
`;
        const { rooms, errors } = parseRoomsText(text(broken, market, '## The Lost Tower\n', '## lunareth MARKET street\n'), PLACES);
        // The market street's own block is right: its door is on the bottom, towards the gate.
        expect(rooms.map((room) => room.place)).toEqual(['Lunareth market street']);
        const out = formatRoomsErrors(errors).split('\n');
        expect(out).toEqual([
            "Lunareth's forest gate, line 12: No door to Rin's café by the forest gate, which Lunareth's forest gate connects to in # Map.",
            `Lunareth's forest gate, line 13: "sofa" is not a piece of the set.`,
            'Lunareth\'s forest gate, line 16: The door to Lunareth market street is on the bottom edge; by the Map it goes on the top edge.',
            'Lunareth\'s forest gate, line 17: The door to The Moonwood is on the right edge; by the Map it goes on the bottom edge.',
            `Lunareth's forest gate, line 18: Only "- piece: <name> <col>,<row> <w>x<h>" and "- door: <col>,<row> <w>x<h> -> <Place>" lines go in a room: "a note".`,
            `The Lost Tower, line 23: "The Lost Tower" is not one of the Story's Places.`,
            `lunareth MARKET street, line 25: "Lunareth market street" has a second block; one block per Place.`,
        ]);
    });

    it("refuses a door to a Place the room doesn't connect to, a second door to one, one to itself, and doors out of Map order", () => {
        const gate = `## Lunareth's forest gate
- door: 6,0 2x1 -> Lunareth market street
- door: 10,0 2x1 -> Lunareth market street
- door: 3,17 2x1 -> Lunareth's forest gate
- door: 14,8 1x2 -> Rin's café by the forest gate
- door: 6,17 2x1 -> The Moonwood
`;
        const market = `## Lunareth market street
- door: 6,17 2x1 -> Lunareth's forest gate
- door: 10,17 2x1 -> The Moonwood
`;
        const { errors } = parseRoomsText(text(gate, market), PLACES);
        expect(formatRoomsErrors(errors)).toBe(
            [
                "Lunareth's forest gate, line 14: A second door to Lunareth market street; each link has exactly one door.",
                "Lunareth's forest gate, line 15: A door never leads back into its own room.",
                'Lunareth market street, line 21: The door to The Moonwood goes to a Place that Lunareth market street does not connect to in # Map.',
                // The gate (x 61) sits right of the Moonwood (x 60), so its bottom door must come second.
                'Lunareth market street, line 21: The doors on the bottom edge are not in the order of their Places from left to right on the Map.',
            ].join('\n'),
        );
        // Order along an edge: two bottom doors whose Places sit right-to-left on the Map are swapped.
        const swapped = parseRoomsText(
            `# Map
- Hub: x 50, y 10; connects to West, East
- West: x 20, y 80; connects to Hub
- East: x 80, y 80; connects to Hub

# Rooms
## Hub
- door: 2,17 2x1 -> East
- door: 9,17 2x1 -> West
`,
            [
                { id: 1, name: 'Hub', x: null, y: null },
                { id: 2, name: 'West', x: null, y: null },
                { id: 3, name: 'East', x: null, y: null },
            ],
        );
        expect(formatRoomsErrors(swapped.errors)).toBe('Hub, line 9: The doors on the bottom edge are not in the order of their Places from left to right on the Map.');
    });

    it('says when there is no # Rooms section', () => {
        expect(parseRoomsText(MAP, PLACES).errors).toEqual([{ place: '# Rooms', line: 1, message: 'There is no # Rooms section.' }]);
    });
});

import type { PaintedMap } from './painted-map.js';

/**
 * The kingdom of The Silver Fox of the Hushwood. The painting is Nao's, accepted by the owner on 2026-12-30
 * (Shared/town-kit/world-map, places.json). Of what lies under the lake there is nothing here, and there must not be.
 */
export const SILVER_FOX_1: PaintedMap = {
    key: 'silver-fox-1',
    width: 941,
    height: 1672,
    chimneys: [{ x: 131, y: 606 }, { x: 241, y: 556 }, { x: 310, y: 565 }, { x: 364, y: 595 }, { x: 428, y: 640 }, { x: 412, y: 665 }, { x: 202, y: 776 }, { x: 394, y: 744 }],
    spots: [
        {
            key: 'valcrest',
            place: 'Valcrest',
            touch: { left: 100, top: 60, right: 770, bottom: 440 },
            nameAt: { x: 435, y: 424 },
            pin: { x: 458, y: 238 },
            ring: { x: 458, y: 316 },
            veil: { x: 435, y: 285, across: 370, down: 185 },
            mist: [
                { picture: 'long', x: 545, y: 268, width: 520, strength: 0.95 },
                { picture: 'streak', x: 250, y: 212, width: 400, strength: 0.95 },
                { picture: 'tops', x: 300, y: 335, width: 560, strength: 0.97 },
                { picture: 'puff', x: 700, y: 290, width: 250, strength: 0.96 },
                { picture: 'wreath', x: 435, y: 345, width: 800, strength: 1 },
            ],
            chimneys: [],
        },
        {
            key: 'brambleford',
            place: 'Brambleford',
            touch: { left: 60, top: 530, right: 490, bottom: 860 },
            nameAt: { x: 298, y: 886 },
            pin: { x: 288, y: 660 },
            ring: { x: 288, y: 738 },
            veil: { x: 280, y: 700, across: 260, down: 180 },
            mist: [
                { picture: 'wreath', x: 280, y: 780, width: 540, strength: 1 },
                { picture: 'tops', x: 270, y: 660, width: 480, strength: 0.9 },
            ],
            chimneys: [],
        },
        {
            key: 'hushwood',
            place: 'The Hushwood',
            touch: { left: 495, top: 450, right: 941, bottom: 860 },
            nameAt: { x: 735, y: 822 },
            pin: { x: 735, y: 657 },
            ring: { x: 735, y: 735 },
            veil: { x: 735, y: 650, across: 270, down: 230 },
            mist: [
                { picture: 'streak', x: 810, y: 516, width: 400, strength: 0.93 },
                { picture: 'puff', x: 556, y: 606, width: 220, strength: 0.95 },
                { picture: 'small', x: 745, y: 745, width: 440, strength: 1 },
                { picture: 'tops', x: 700, y: 778, width: 480, strength: 0.95 },
                { picture: 'puff', x: 880, y: 700, width: 230, strength: 0.95 },
            ],
            chimneys: [],
        },
        {
            key: 'cottage',
            place: "Rin's Lakeside Cottage",
            touch: { left: 95, top: 1160, right: 500, bottom: 1470 },
            nameAt: { x: 285, y: 1462 },
            pin: { x: 350, y: 1287 },
            ring: { x: 350, y: 1365 },
            veil: { x: 300, y: 1300, across: 230, down: 150 },
            mist: [
                { picture: 'puff', x: 165, y: 1290, width: 210, strength: 0.95 },
                { picture: 'small', x: 300, y: 1385, width: 460, strength: 1 },
                { picture: 'streak', x: 300, y: 1420, width: 440, strength: 0.95 },
            ],
            chimneys: [{ x: 253, y: 1178 }],
        },
        {
            key: 'mirror-lake',
            place: 'Mirror Lake',
            touch: { left: 505, top: 1090, right: 941, bottom: 1500 },
            nameAt: { x: 700, y: 1400 },
            pin: { x: 690, y: 967 },
            ring: { x: 690, y: 1045 },
            veil: { x: 680, y: 1250, across: 270, down: 180 },
            mist: [
                { picture: 'streak', x: 640, y: 1160, width: 520, strength: 0.93 },
                { picture: 'long', x: 715, y: 1262, width: 460, strength: 0.92 },
                { picture: 'wreath', x: 690, y: 1345, width: 560, strength: 0.95 },
            ],
            chimneys: [],
        },
    ],
};

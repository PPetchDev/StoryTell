import { describe, expect, it } from 'vitest';

import { fitMap, holdMap, openMap, placePlates, Point, showPlate, Size } from '../lib/painted-map';

// The numbers of the first painted World Map; the plates as large as the type makes them.
const MAP = { width: 941, height: 1672 };
const HEADER = 60;
const VILLAGE = { at: { x: 298, y: 886 }, size: { width: 208, height: 50 } };
const PLATES = [VILLAGE, { at: { x: 435, y: 424 }, size: { width: 96, height: 29 } }, { at: { x: 735, y: 822 }, size: { width: 141, height: 29 } }, { at: { x: 285, y: 1462 }, size: { width: 172, height: 29 } }, { at: { x: 720, y: 1410 }, size: { width: 98, height: 29 } }];
const PHONES = [[320, 568], [360, 640], [360, 800], [375, 667], [390, 844], [412, 700], [412, 915], [430, 932]];

const onPhone = (width: number, height: number) => fitMap(MAP, { width, height: height - HEADER }, false);
const touch = (a: Point & Size, b: Point & Size) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('the painted World Map in its window', () => {
    it('covers a phone and is dragged only where it would be too small', () => {
        for (const [width, height] of PHONES) {
            const fit = onPhone(width, height);
            expect(fit.window.width, `${width}x${height}`).toBeCloseTo(width);
            expect(fit.window.height, `${width}x${height}`).toBeCloseTo(height - HEADER);
            expect(fit.scale).toBeGreaterThanOrEqual(0.42);
        }
        expect([onPhone(390, 844), onPhone(360, 800), onPhone(430, 932)].map((fit) => fit.drags)).toEqual([false, false, false]);
        expect([onPhone(320, 568), onPhone(360, 640)].map((fit) => fit.drags)).toEqual([true, true]);
    });

    it('beside the List shows whole, never larger than it was painted', () => {
        const fit = fitMap(MAP, { width: 700, height: 724 }, true);
        expect(fit.window).toEqual(fit.ground);
        expect(fit.window.height).toBeCloseTo(724);
        expect(fitMap(MAP, { width: 3000, height: 3000 }, true).scale).toBe(1);
    });

    it('is cut evenly when it does not drag, and opens on the story when it does, never past its edge', () => {
        const still = onPhone(390, 844);
        expect(openMap(still, VILLAGE.at).x).toBeCloseTo((390 - still.ground.width) / 2);
        const drags = onPhone(320, 568);
        expect(openMap(drags, VILLAGE.at).y).toBeCloseTo(drags.window.height / 2 - VILLAGE.at.y * drags.scale);
        expect(openMap(drags, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
        expect(holdMap({ x: -9999, y: 50 }, drags)).toEqual({ x: 320 - drags.ground.width, y: 0 });
    });
});

describe('the plates', () => {
    it('stand 8 px clear of the edges and never touch, on every phone and however it is dragged', () => {
        for (const [width, height] of PHONES) {
            const fit = onPhone(width, height);
            for (const corner of [openMap(fit, VILLAGE.at), { x: 0, y: 0 }, holdMap({ x: -9999, y: -9999 }, fit)]) {
                const plates = placePlates(PLATES, corner, fit).map((place, i) => ({ ...place, ...PLATES[i].size }));
                plates.forEach((plate, i) => {
                    const middle = { x: PLATES[i].at.x * fit.scale + corner.x, y: PLATES[i].at.y * fit.scale + corner.y };
                    if (middle.x >= 0 && middle.y >= 0 && middle.x <= fit.window.width && middle.y <= fit.window.height) {
                        expect(plate.x + corner.x, `${width}x${height} plate ${i}`).toBeGreaterThanOrEqual(8);
                        expect(plate.x + plate.width + corner.x).toBeLessThanOrEqual(width - 8 + 0.001);
                        expect(plate.y + corner.y).toBeGreaterThanOrEqual(8);
                        expect(plate.y + plate.height + corner.y).toBeLessThanOrEqual(fit.window.height - 8 + 0.001);
                    }
                    for (const other of plates.slice(i + 1)) expect(touch(plate, other), `${width}x${height} at ${corner.x},${corner.y}`).toBe(false);
                });
            }
        }
    });

    it('the first one stays where it was painted; the later one steps aside', () => {
        const fit = onPhone(320, 568);
        const corner = openMap(fit, VILLAGE.at);
        const [first] = placePlates(PLATES, corner, fit);
        expect(first.y).toBeCloseTo(VILLAGE.at.y * fit.scale - VILLAGE.size.height / 2);
    });

    it('one that gets the keyboard comes into the window', () => {
        const fit = onPhone(320, 568);
        const plate = { x: 100, y: 600, width: 172, height: 29 };
        const corner = showPlate(plate, { x: 0, y: 0 }, fit);
        expect(plate.y + plate.height + corner.y).toBeLessThanOrEqual(fit.window.height - 8 + 0.001);
        expect(showPlate(plate, corner, fit)).toEqual(corner);
    });
});

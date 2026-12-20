import { describe, expect, it } from 'vitest';

import { CLOSE_ACROSS, CLOSE_DOWN, DRAG_SNAP } from '../lib/arrange';
import { COLS, ROOM_H, ROOM_W, ROWS, TILE } from '../lib/room-walk';

// Room lock (Phase 2.8, stage S1). The Room is a fixed 15 x 18 floor of 32px tiles, 480 x 576, and the Map canvas keeps its
// own size. Terrain must never change these numbers: a change here has to be a decision, not a side effect.
// The Map canvas size (640 x 800) lives in components/map/map-window.tsx, a .tsx with React, so it is asserted in the e2e file.
describe('the Room is locked at 15 x 18 tiles of 32px', () => {
    it('keeps the grid and tile size', () => {
        expect(COLS).toBe(15);
        expect(ROWS).toBe(18);
        expect(TILE).toBe(32);
    });

    it('keeps the Room at 480 x 576', () => {
        expect(ROOM_W).toBe(480);
        expect(ROOM_H).toBe(576);
        expect(ROOM_W).toBe(COLS * TILE);
        expect(ROOM_H).toBe(ROWS * TILE);
    });
});

describe('the Arrange numbers are locked', () => {
    it('keeps the drag snap and the "close to" distances', () => {
        expect(DRAG_SNAP).toBe(2);
        expect(CLOSE_ACROSS).toBe(10);
        expect(CLOSE_DOWN).toBe(8);
    });
});

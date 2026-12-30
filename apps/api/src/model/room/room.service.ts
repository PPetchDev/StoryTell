import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { ChatRoomCharacterEntity, ChatRoomStateEntity, ChatVisitedPlaceEntity } from './room.entities.js';

/** A spot in a Room: whole tiles on the grid, half tiles in a painted Room. */
export interface RoomSpot {
    col: number;
    row: number;
}

/** Where the owner and the Characters last stood in one Place's room in one Chat. */
export interface RoomState {
    owner: RoomSpot | null;
    characters: (RoomSpot & { characterId: number })[];
}

/** Rooms of Places in a Chat (Map step 2b): which Places the Chat has visited, and where people stood. */
@Injectable()
export class RoomModelService {
    constructor(
        @InjectRepository(ChatVisitedPlaceEntity) private readonly visits: Repository<ChatVisitedPlaceEntity>,
        @InjectRepository(ChatRoomStateEntity) private readonly states: Repository<ChatRoomStateEntity>,
        @InjectRepository(ChatRoomCharacterEntity) private readonly spots: Repository<ChatRoomCharacterEntity>,
        @InjectDataSource() private readonly dataSource: DataSource,
    ) {}

    /** The ids of the Story's Places the Chat has been at. */
    async visitedPlaceIds(chatId: number): Promise<number[]> {
        const rows = await this.visits.find({ where: { chatId }, order: { placeId: 'ASC' } });
        return rows.map((row) => row.placeId);
    }

    async stateOf(chatId: number, placeId: number): Promise<RoomState> {
        const [state, spots] = await Promise.all([
            this.states.findOneBy({ chatId, placeId }),
            this.spots.find({ where: { chatId, placeId }, order: { characterId: 'ASC' } }),
        ]);
        const owner = state && state.ownerCol !== null && state.ownerRow !== null ? { col: state.ownerCol, row: state.ownerRow } : null;
        return { owner, characters: spots.map(({ characterId, col, row }) => ({ characterId, col, row })) };
    }

    /**
     * Saves where people stand, all or none. `owner` undefined keeps the owner's spot, null clears
     * it; each listed Character's spot is set, unlisted ones keep theirs.
     */
    async saveState(chatId: number, placeId: number, owner: RoomSpot | null | undefined, characters: RoomState['characters']): Promise<void> {
        await this.dataSource.transaction(async (manager: EntityManager) => {
            if (owner !== undefined) {
                await manager.query(
                    `INSERT INTO "chat_room_state" ("chat_id", "place_id", "owner_col", "owner_row") VALUES ($1, $2, $3, $4)
                     ON CONFLICT ("chat_id", "place_id") DO UPDATE SET "owner_col" = $3, "owner_row" = $4, "updated_at" = now()`,
                    [chatId, placeId, owner?.col ?? null, owner?.row ?? null],
                );
            }
            for (const { characterId, col, row } of characters) {
                await manager.query(
                    `INSERT INTO "chat_room_character" ("chat_id", "place_id", "character_id", "col", "row") VALUES ($1, $2, $3, $4, $5)
                     ON CONFLICT ("chat_id", "place_id", "character_id") DO UPDATE SET "col" = $4, "row" = $5`,
                    [chatId, placeId, characterId, col, row],
                );
            }
        });
    }
}

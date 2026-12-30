import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Where the owner last stood in one Place's room in one Chat (Map, step 2b). View only: nothing in
 * the story reads it. Goes with the Chat or the Place.
 */
@Entity('chat_room_state')
export class ChatRoomStateEntity {
    @PrimaryColumn({ name: 'chat_id', type: 'integer' })
    chatId: number;

    @PrimaryColumn({ name: 'place_id', type: 'integer' })
    placeId: number;

    /** Null (with the row) until the owner first stands in the room. Whole tiles in a grid Room, half tiles in a painted one. */
    @Column({ name: 'owner_col', type: 'real', nullable: true })
    ownerCol: number | null;

    @Column({ name: 'owner_row', type: 'real', nullable: true })
    ownerRow: number | null;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt: Date;
}

/** Where one Character last stood in one Place's room in one Chat. Goes with the Chat, the Place or the Character. */
@Entity('chat_room_character')
export class ChatRoomCharacterEntity {
    @PrimaryColumn({ name: 'chat_id', type: 'integer' })
    chatId: number;

    @PrimaryColumn({ name: 'place_id', type: 'integer' })
    placeId: number;

    @PrimaryColumn({ name: 'character_id', type: 'integer' })
    characterId: number;

    @Column({ type: 'real' })
    col: number;

    @Column({ type: 'real' })
    row: number;
}

/**
 * A Place of the Story a Chat's story has been at: written when the Judge's judgement sets the
 * Chat's Place to one of the Story's Places. Taking that Message back keeps it; Reset Chat clears
 * it. With the Places the Chat's records name, it is what makes a Place's room open to the Chat.
 */
@Entity('chat_visited_place')
export class ChatVisitedPlaceEntity {
    @PrimaryColumn({ name: 'chat_id', type: 'integer' })
    chatId: number;

    @PrimaryColumn({ name: 'place_id', type: 'integer' })
    placeId: number;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;
}

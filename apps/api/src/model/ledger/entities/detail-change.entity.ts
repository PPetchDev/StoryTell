import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { Relation } from 'typeorm';

import type { ChatEntity } from '../../chat/entities/chat.entity.js';
import type { MessageEntity } from '../../chat/entities/message.entity.js';
import type { CharacterEntity } from '../../story/entities/character.entity.js';

/** What a Detail change is about (.scratch/info-box/spec.md). */
export enum DetailKind {
    /** Where the story is. */
    Place = 'place',
    Weather = 'weather',
    /** What one Character is wearing. */
    Outfit = 'outfit',
    /**
     * What one Character is after now, in a short phrase from their side (.scratch/character-minds/spec.md);
     * an empty value means they have none any more.
     */
    Goal = 'goal',
    /** One of the Chat's established facts (.scratch/story-quality/spec.md), as `topic: fact`; an empty fact drops the topic. */
    Fact = 'fact',
    /** What a reply said against an established fact, as `topic: what was said`; read by the next turn only. */
    Slip = 'slip',
    /**
     * What has lastingly changed about one Character in this Chat compared with their card, as facts
     * (.scratch/growing-cards/spec.md); an empty value clears it.
     */
    Now = 'now',
    /**
     * One of the Chat's Items (.scratch/story-items/spec.md), as JSON `{name, holder, how, end}`;
     * `{name, removed: true}` is the user deleting it. The newest record of a name wins.
     */
    Item = 'item',
    /**
     * One of the Chat's people met (.scratch/people-met/spec.md), as JSON `{name, who}`;
     * `{name, removed: true}` is the user deleting them. The newest record of a name wins.
     */
    Person = 'person',
    /**
     * One of the Chat's loose ends (.scratch/open-threads/spec.md), as JSON `{text, state, cause}`;
     * `{text, removed: true}` is the user deleting it. The newest record of a text wins.
     */
    LooseEnd = 'loose_end',
    /**
     * A Character pressed the user for something the user's Message was not about
     * (.scratch/reply-repair/spec.md), as `Character: what for`; read by the next turn only.
     */
    Pressing = 'pressing',
    /**
     * How the user (no Character) or one Character is right now in body or senses
     * (.scratch/scene-state/spec.md); an empty value clears it.
     */
    Condition = 'condition',
    /**
     * How the place the Chat is in should look now (.scratch/living-stage/spec.md), as JSON
     * `{weather, indoors}`; asked only in a Chat that dresses the stage. Never shown as text.
     */
    Look = 'look',
}

/**
 * A Chat's Place, Weather or one Character's Outfit as an AI Message's judgement set it, recorded
 * against that Message. The Chat's current value of each is its newest record, so a rewind of the
 * Message puts the one before back just by taking this one away. An Outfit goes with its Character.
 */
@Entity('detail_change')
export class DetailChangeEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Index()
    @Column({ name: 'chat_id', type: 'integer' })
    chatId: number;

    @ManyToOne('ChatEntity', { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'chat_id' })
    chat: Relation<ChatEntity>;

    @Column({ type: 'text' })
    kind: DetailKind;

    /** The Character an Outfit is of, or who a pressing note is about; NULL for the Place and the Weather. */
    @Column({ name: 'character_id', type: 'integer', nullable: true })
    characterId: number | null;

    @ManyToOne('CharacterEntity', { onDelete: 'CASCADE', nullable: true })
    @JoinColumn({ name: 'character_id' })
    character: Relation<CharacterEntity> | null;

    @Column({ type: 'text' })
    value: string;

    /**
     * The AI Message whose judgement set it; NULL for the user's own Now note
     * (.scratch/growing-cards/spec.md), which no rewind of a Message takes away.
     */
    @Index()
    @Column({ name: 'message_id', type: 'integer', nullable: true })
    messageId: number | null;

    @ManyToOne('MessageEntity', { onDelete: 'CASCADE', nullable: true })
    @JoinColumn({ name: 'message_id' })
    message: Relation<MessageEntity> | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;
}

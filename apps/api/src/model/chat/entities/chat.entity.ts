import {
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';

import type { PersonaEntity } from '../../persona/entities/persona.entity.js';
import type { SceneEntity } from '../../story/entities/scene.entity.js';
import type { StoryEntity } from '../../story/entities/story.entity.js';
import type { ChatSittingOutEntity } from './chat-sitting-out.entity.js';
import type { MessageEntity } from './message.entity.js';

/** Spec: "Story clock". Where a Chat's story is in the day, in order through it. */
export const TIMES_OF_DAY = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

/** Who wrote a Chat's current Story so far. */
export type StorySoFarAuthor = 'ai' | 'user';

/** A Chat as the list shows it. */
export interface ChatSummary {
    id: number;
    storyId: number;
    title: string;
    createdAt: string;
    lastPlayedAt: string;
    /** When the Chat was archived (.scratch/archive-a-chat/spec.md); null while it is not. */
    archivedAt: string | null;
}

/**
 * One playthrough of a Story (spec: "Chat"). The worn identity is the Story's Role while
 * `personaId` is null, else that Persona; `currentSceneId` null means free play.
 */
@Entity('chat')
export class ChatEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Index()
    @Column({ name: 'story_id', type: 'integer' })
    storyId: number;

    @ManyToOne('StoryEntity', { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'story_id' })
    story: Relation<StoryEntity>;

    @Column({ type: 'text' })
    title: string;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;

    @Column({ name: 'last_played_at', type: 'timestamptz', default: () => 'now()' })
    lastPlayedAt: Date;

    /**
     * When the Chat was put away (.scratch/archive-a-chat/spec.md): out of the Chat list and the
     * Continue row, no Reach-outs, everything kept. Null while it is not; any turn clears it, and a
     * Branch never copies it.
     */
    @Column({ name: 'archived_at', type: 'timestamptz', nullable: true })
    archivedAt: Date | null;

    @Column({ name: 'current_scene_id', type: 'integer', nullable: true })
    currentSceneId: number | null;

    @ManyToOne('SceneEntity', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'current_scene_id' })
    currentScene: Relation<SceneEntity> | null;

    /**
     * Spec: "Story clock". The current Time of day; null until the story makes one clear. Set
     * and rolled back with the ledger's TimeChanges, like `currentSceneId` with SceneAdvances.
     */
    @Column({ name: 'time_of_day', type: 'text', nullable: true })
    timeOfDay: TimeOfDay | null;

    // Swapping identity is Chat state outside the ledger: never rolled back, kept by reset.
    @Column({ name: 'persona_id', type: 'integer', nullable: true })
    personaId: number | null;

    // Loaded by ChatModelService.findWithMessages(), so the worn identity can be read off the Chat.
    @ManyToOne('PersonaEntity', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'persona_id' })
    persona: Relation<PersonaEntity> | null;

    // Spec: "Story so far". Chat state outside the ledger: rewinds into it and Reset clear it.
    @Column({ name: 'story_so_far', type: 'text', nullable: true })
    storySoFar: string | null;

    /** The position of the last Message the Story so far covers; null while there is none. */
    @Column({ name: 'story_so_far_through', type: 'integer', nullable: true })
    storySoFarThrough: number | null;

    @Column({ name: 'story_so_far_by', type: 'text', default: 'ai' })
    storySoFarBy: StorySoFarAuthor;

    @Column({ name: 'story_so_far_updated_at', type: 'timestamptz', nullable: true })
    storySoFarUpdatedAt: Date | null;

    /** Why the last update failed; null once one succeeds. Never blocks a send. */
    @Column({ name: 'story_so_far_failed', type: 'text', nullable: true })
    storySoFarFailed: string | null;

    /** The user's last own text, sent with every rewrite as corrections that win. */
    @Column({ name: 'story_so_far_corrections', type: 'text', nullable: true })
    storySoFarCorrections: string | null;

    /** The Chat this one was branched from; null for a Chat never branched, or once that Chat is deleted. */
    @Index()
    @Column({ name: 'branched_from_chat_id', type: 'integer', nullable: true })
    branchedFromChatId: number | null;

    @ManyToOne('ChatEntity', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'branched_from_chat_id' })
    branchedFromChat: Relation<ChatEntity> | null;

    /** The Message the user tapped there (a User Message itself when branched from one); null once it is gone. */
    @Index()
    @Column({ name: 'branched_from_message_id', type: 'integer', nullable: true })
    branchedFromMessageId: number | null;

    @ManyToOne('MessageEntity', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'branched_from_message_id' })
    branchedFromMessage: Relation<MessageEntity> | null;

    /**
     * The Author's note (.scratch/authors-note/spec.md): the user's standing direction for this
     * Chat, trimmed; empty means none. Chat state outside the ledger, like the worn identity: an
     * edit or Regenerate never touches it, Reset keeps it, a Branch copies it.
     */
    @Column({ name: 'authors_note', type: 'text', default: '' })
    authorsNote: string;

    /**
     * The Player's notebook (.scratch/players-notebook/spec.md): the user's private notes for this
     * Chat, trimmed; empty means none. No prompt ever reads it. Reset keeps it, a Branch copies it.
     */
    @Column({ name: 'notebook', type: 'text', default: '' })
    notebook: string;

    /**
     * Read replies aloud (.scratch/read-aloud/spec.md, "Auto-read"): new replies of turns started
     * in a tab play by themselves there. Off by default; Reset keeps it, a Branch copies it.
     */
    @Column({ name: 'auto_read', type: 'boolean', default: false })
    autoRead: boolean;

    /**
     * Whether the Judge may suggest an Ending in this Chat (.scratch/endings/spec.md). On by
     * default; waving a suggested Ending away turns it off, Reset turns it on, a Branch copies it.
     */
    @Column({ name: 'ending_suggestions', type: 'boolean', default: true })
    endingSuggestions: boolean;

    /**
     * Whether the Characters write Diary entries by themselves as the story goes (.scratch/diary/spec.md).
     * On by default; the user turns it off or on, a Branch copies it, Reset keeps it.
     */
    @Column({ name: 'auto_diary', type: 'boolean', default: true })
    autoDiary: boolean;

    /**
     * Whether the stage is dressed as the story goes (.scratch/dressed-stage/spec.md): places drawn
     * as the Chat reaches them, and the Characters drawn in the outfits it has them in. Off by
     * default, since it draws on the Venice pool; a Branch copies it, Reset keeps it.
     */
    @Column({ name: 'dress_stage', type: 'boolean', default: false })
    dressStage: boolean;

    /**
     * Whether each Character thinks on their own before a reply (.scratch/character-minds/spec.md).
     * On by default; the user turns it off or on, a Branch copies it, Reset keeps it.
     */
    @Column({ name: 'character_thoughts', type: 'boolean', default: true })
    characterThoughts: boolean;

    /**
     * Whether each reply is checked for continuity mistakes before it is shown, and written once
     * more when it has any (.scratch/characters-think-first/spec.md). On by default; a Branch copies it.
     */
    @Column({ name: 'check_replies', type: 'boolean', default: true })
    checkReplies: boolean;

    /**
     * Whether Characters away from the moment do things on their own (.scratch/meanwhile/spec.md).
     * On by default; the user turns it off or on, a Branch copies it, Reset keeps it.
     */
    @Column({ name: 'characters_live', type: 'boolean', default: true })
    charactersLive: boolean;

    /**
     * Whether the Chat shows only the Characters met so far (.scratch/hide-characters-not-met/spec.md).
     * On for new Chats, off for those made before it; the user turns it off or on ("Show the whole
     * cast"), a Branch copies it.
     */
    @Column({ name: 'hide_unmet', type: 'boolean', default: true })
    hideUnmet: boolean;

    /**
     * The answers to its Story's Opening questions (.scratch/opening-questions/spec.md), one per
     * question when the Chat was made; null when the Story asked none. Reset keeps them, a Branch
     * copies them.
     */
    @Column({ name: 'opening_answers', type: 'jsonb', nullable: true })
    openingAnswers: Record<string, string> | null;

    // Loaded only through ChatModelService.findWithMessages(); never auto-loaded.
    @OneToMany('MessageEntity', 'chat')
    messages: Relation<MessageEntity[]>;

    /** The Characters sitting out (.scratch/speaker-controls/spec.md); loaded only through findWithMessages(). */
    @OneToMany('ChatSittingOutEntity', 'chat')
    sittingOut: Relation<ChatSittingOutEntity[]>;

    /** The ids of the Characters sitting out; none on a Chat loaded without the set. */
    sittingOutIds(): number[] {
        return (this.sittingOut ?? []).map((row) => row.characterId);
    }

    toSummary(): ChatSummary {
        return {
            id: this.id,
            storyId: this.storyId,
            title: this.title,
            createdAt: this.createdAt.toISOString(),
            lastPlayedAt: this.lastPlayedAt.toISOString(),
            archivedAt: this.archivedAt?.toISOString() ?? null,
        };
    }
}

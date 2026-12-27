import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Req, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { ChatManagerService } from '../../manager/chat/chat.service.js';
import { PeopleMetService } from '../../manager/chat/people-met.service.js';
import { LooseEndsService } from '../../manager/chat/loose-ends.service.js';
import {
    ChooseReplyVersionRequestBodyDTO,
    EditMessageRequestBodyDTO,
    UpdateChatRequestBodyDTO,
    CreateChatRequestBodyDTO,
    SendMessageRequestBodyDTO,
    SetAuthorsNoteRequestBodyDTO,
    SetNotebookRequestBodyDTO,
    SetConditionRequestBodyDTO,
    SetNowNoteRequestBodyDTO,
    SetFactRequestBodyDTO,
    SetItemRequestBodyDTO,
    SetPersonRequestBodyDTO,
    SetLooseEndRequestBodyDTO,
    SetSittingOutRequestBodyDTO,
    SwapIdentityRequestBodyDTO,
    TurnRequestBodyDTO,
    WriteForMeRequestBodyDTO,
} from './dto/chat.request.dto.js';
import {
    ArchivedChatsResponseBodyDTO,
    BranchResponseBodyDTO,
    ChatDashboardResponseBodyDTO,
    ChatProgressDTO,
    ChatResponseBodyDTO,
    ChatStageResponseBodyDTO,
    EditMessageResponseBodyDTO,
    ListChatsResponseBodyDTO,
} from './dto/chat.response.dto.js';
import { LoreInPlayResponseBodyDTO } from './dto/lore-in-play.response.dto.js';
import { DocumentsInPlayResponseBodyDTO } from './dto/documents-in-play.response.dto.js';
import { SuggestionsResponseBodyDTO } from './dto/suggestions.response.dto.js';
import { WriteForMeResponseBodyDTO } from './dto/write-for-me.response.dto.js';
import { ThaiReadingResponseBodyDTO } from './dto/thai-reading.response.dto.js';
import { DiaryEntryResponseBodyDTO, DiaryResponseBodyDTO } from './dto/diary.response.dto.js';
import { LiveTurns } from './live-turns.js';
import { StopsWatch } from './stop-watch.interceptor.js';
import { answerTurn, followTurn } from './turn-response.js';

const Id = (name: string) => Param(name, ParseIntPipe);

/**
 * Chats per Story: create, list, rename, reset, delete, swap the worn identity, send, retry,
 * continue, edit a Message, regenerate the newest reply, the read-only dashboard and a retry of either background call (spec: "API surface").
 *
 * The five turn endpoints (send, retry, continue, a User Message edit, regenerate) answer
 * server-sent events instead when asked with `Accept: text/event-stream` (see turn-response.ts),
 * so they write their own answer. A streamed turn is written to the end whatever happens to its
 * request; the client picks it up again by its id, and stops it with its own request
 * (.scratch/resume-reply/spec.md).
 */
@ApiTags('Chats')
@Controller('stories/:storyId/chats')
export class ChatApiController {
    constructor(
        private readonly chatManager: ChatManagerService,
        private readonly turns: LiveTurns,
        private readonly peopleMet: PeopleMetService,
        private readonly looseEnds: LooseEndsService,
    ) {}

    @Get()
    @ApiOkResponse({ type: ListChatsResponseBodyDTO })
    async list(@Id('storyId') storyId: number): Promise<ListChatsResponseBodyDTO> {
        return this.chatManager.listChats(storyId);
    }

    @Post()
    @ApiCreatedResponse({ type: ChatResponseBodyDTO })
    create(@Id('storyId') storyId: number, @Body() body: CreateChatRequestBodyDTO): Promise<ChatResponseBodyDTO> {
        return this.chatManager.createChat(storyId, body?.answers);
    }

    /** The Story's archived Chats, newest archived first (.scratch/archive-a-chat/spec.md). */
    @Get('archived')
    @ApiOkResponse({ type: ArchivedChatsResponseBodyDTO })
    archived(@Id('storyId') storyId: number): Promise<ArchivedChatsResponseBodyDTO> {
        return this.chatManager.listArchivedChats(storyId);
    }

    @Get(':chatId')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    get(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.getChat(storyId, chatId);
    }

    /** What the Chat's stage shows now, without its Messages: for a page that watches it being drawn. */
    @Get(':chatId/stage')
    @ApiOkResponse({ type: ChatStageResponseBodyDTO })
    async stage(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatStageResponseBodyDTO> {
        return { stage: await this.chatManager.stage(storyId, chatId) };
    }

    /** Whether the work after the newest reply still runs, and a word that changes as it ends: to ask each second in place of the whole Chat. */
    @Get(':chatId/progress')
    @ApiOkResponse({ type: ChatProgressDTO })
    progress(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatProgressDTO> {
        return this.chatManager.progress(storyId, chatId);
    }

    @Patch(':chatId')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    update(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: UpdateChatRequestBodyDTO,
    ): Promise<ChatResponseBodyDTO> {
        return this.chatManager.updateChat(storyId, chatId, body);
    }

    /** Wears a Persona, or the Story's Role for null, from the next User Message on. Never rolled back. */
    @Put(':chatId/identity')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    swapIdentity(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: SwapIdentityRequestBodyDTO,
    ): Promise<ChatResponseBodyDTO> {
        return this.chatManager.swapIdentity(storyId, chatId, body.personaId);
    }

    /** Sets the Author's note, read from the next turn on; whitespace only clears it. Never rolled back. */
    @Put(':chatId/authors-note')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setAuthorsNote(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: SetAuthorsNoteRequestBodyDTO,
    ): Promise<ChatResponseBodyDTO> {
        return this.chatManager.setAuthorsNote(storyId, chatId, body.text);
    }

    /** Sets the Player's notebook (.scratch/players-notebook/spec.md): private notes no prompt reads; whitespace only clears it. */
    @Put(':chatId/notebook')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setNotebook(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: SetNotebookRequestBodyDTO,
    ): Promise<ChatResponseBodyDTO> {
        return this.chatManager.setNotebook(storyId, chatId, body.text);
    }

    /** Sets the user's own Now note for one Character (.scratch/growing-cards/spec.md); whitespace only clears it. Never rolled back. */
    @Put(':chatId/characters/:characterId/now')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setNowNote(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('characterId') characterId: number,
        @Body() body: SetNowNoteRequestBodyDTO,
    ): Promise<ChatResponseBodyDTO> {
        return this.chatManager.setNowNote(storyId, chatId, characterId, body.text);
    }

    /** Sets the user's own Condition for themselves or one Character (.scratch/scene-state/spec.md); whitespace only clears it. Never rolled back. */
    @Put(':chatId/conditions')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setCondition(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Body() body: SetConditionRequestBodyDTO): Promise<ChatResponseBodyDTO> {
        return this.chatManager.setCondition(storyId, chatId, body.characterId ?? null, body.text);
    }

    /** Sets the user's own Established fact for a topic (.scratch/facts-panel/spec.md); whitespace only deletes it. Never rolled back. */
    @Put(':chatId/facts')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setFact(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Body() body: SetFactRequestBodyDTO): Promise<ChatResponseBodyDTO> {
        return this.chatManager.setFact(storyId, chatId, body.topic, body.fact);
    }

    /** Sets or deletes the user's own Item (.scratch/story-items/spec.md). Never rolled back. */
    @Put(':chatId/items')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setItem(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Body() body: SetItemRequestBodyDTO): Promise<ChatResponseBodyDTO> {
        return this.chatManager.setItem(storyId, chatId, body);
    }

    /** Sets or deletes the user's own person met (.scratch/people-met/spec.md). Never rolled back. */
    @Put(':chatId/people')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setPerson(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Body() body: SetPersonRequestBodyDTO): Promise<ChatResponseBodyDTO> {
        return this.peopleMet.setPerson(storyId, chatId, body);
    }

    /** Sets, marks or deletes the user's own loose end (.scratch/open-threads/spec.md). Never rolled back. */
    @Put(':chatId/loose-ends')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setLooseEnd(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Body() body: SetLooseEndRequestBodyDTO): Promise<ChatResponseBodyDTO> {
        return this.looseEnds.setLooseEnd(storyId, chatId, body);
    }

    /**
     * Dismisses the pending Roll offer (.scratch/judge-rolls/spec.md); it still counts for the gap
     * between offers. With none pending, answers the same Chat.
     */
    @Delete(':chatId/roll-offer')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    dismissRollOffer(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.dismissRollOffer(storyId, chatId);
    }

    /** Replaces who is sitting out, read from the next turn on. Never rolled back. */
    @Put(':chatId/sitting-out')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    setSittingOut(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: SetSittingOutRequestBodyDTO,
    ): Promise<ChatResponseBodyDTO> {
        return this.chatManager.setSittingOut(storyId, chatId, body.characterIds);
    }

    /**
     * Archives the Chat (.scratch/archive-a-chat/spec.md): out of the Chat list and the Continue row,
     * no Reach-outs, everything kept. A running Watch stops first; refused while a turn is written.
     */
    @Post(':chatId/archive')
    @StopsWatch()
    @HttpCode(200)
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    archive(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.archiveChat(storyId, chatId);
    }

    /** Brings an archived Chat back into the Chat list, as it was. */
    @Post(':chatId/unarchive')
    @HttpCode(200)
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    unarchive(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.unarchiveChat(storyId, chatId);
    }

    @Delete(':chatId')
    @StopsWatch()
    @HttpCode(204)
    @ApiNoContentResponse({ description: 'The Chat and its Messages are gone.' })
    remove(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<void> {
        return this.chatManager.deleteChat(storyId, chatId);
    }

    /** Stores the User Message and writes the turn. On a failed turn the error is the gateway's. */
    @Post(':chatId/messages')
    @StopsWatch()
    @ApiCreatedResponse({ type: ChatResponseBodyDTO })
    @ApiProduces('application/json', 'text/event-stream')
    send(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: SendMessageRequestBodyDTO,
        @Req() request: Request,
        @Res() response: Response,
    ): Promise<void> {
        return answerTurn<ChatResponseBodyDTO>(request, response, 201, this.turns, chatId, (stream) =>
            this.chatManager.send(storyId, chatId, body.text, stream, body.nudgeCharacterId, body.cue, body.roll === true, body.rollStat ?? null, body.face ?? null),
        );
    }

    @Post(':chatId/retry')
    @StopsWatch()
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    @ApiProduces('application/json', 'text/event-stream')
    retry(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: TurnRequestBodyDTO,
        @Req() request: Request,
        @Res() response: Response,
    ): Promise<void> {
        return answerTurn<ChatResponseBodyDTO>(request, response, 200, this.turns, chatId, (stream) =>
            this.chatManager.retry(storyId, chatId, stream, body?.nudgeCharacterId, body?.cue),
        );
    }

    /**
     * Spec: "Continue". The Narrator writes on without a User Message: the reply is stored as
     * an AI Message and nothing else. A failed call stores nothing; the error is the gateway's.
     */
    @Post(':chatId/continue')
    @StopsWatch()
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    @ApiProduces('application/json', 'text/event-stream')
    continue(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: TurnRequestBodyDTO,
        @Req() request: Request,
        @Res() response: Response,
    ): Promise<void> {
        return answerTurn<ChatResponseBodyDTO>(request, response, 200, this.turns, chatId, (stream) =>
            this.chatManager.continueChat(storyId, chatId, stream, body?.nudgeCharacterId, body?.cue),
        );
    }

    /**
     * .scratch/endings/spec.md, "The Epilogue": the Narrator closes the story, for the Ending the
     * Chat reached or, with none, for an end the user chose. Gated and stored like a Continue; the
     * reply is an AI Message marked as the Epilogue. Refused right after an Epilogue.
     */
    @Post(':chatId/epilogue')
    @StopsWatch()
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    @ApiProduces('application/json', 'text/event-stream')
    epilogue(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Req() request: Request, @Res() response: Response): Promise<void> {
        return answerTurn<ChatResponseBodyDTO>(request, response, 200, this.turns, chatId, (stream) => this.chatManager.writeEpilogue(storyId, chatId, stream));
    }

    /**
     * .scratch/resume-reply/spec.md, "Resume": a streamed turn of this Chat picked up again by the
     * id its client gave it, as server-sent events: the reply so far, the rest as it is written,
     * then `done`, `error` or `stopped`. A turn the API doesn't know (any more) answers 204.
     */
    @Get(':chatId/turns/:turnId')
    @ApiProduces('text/event-stream')
    @ApiOkResponse({ description: 'The turn as server-sent events.' })
    @ApiNoContentResponse({ description: 'No such turn: read the Chat as stored.' })
    async resumeTurn(@Id('storyId') _storyId: number, @Id('chatId') chatId: number, @Param('turnId') turnId: string, @Res() response: Response): Promise<void> {
        const turn = this.turns.find(turnId, chatId);
        if (!turn) {
            response.status(204).end();
            return;
        }
        await followTurn(turn, response);
    }

    /**
     * ■ Stop (.scratch/resume-reply/spec.md, "Stop"): aborts the streamed turn, which then fails
     * as a failed call does and stores nothing, and answers once it has unwound. A turn that
     * ended, or an unknown one, is left as it is.
     */
    @Post(':chatId/turns/:turnId/stop')
    @HttpCode(204)
    @ApiNoContentResponse({ description: 'The turn is stopped, or had already ended.' })
    stopTurn(@Id('storyId') _storyId: number, @Id('chatId') chatId: number, @Param('turnId') turnId: string): Promise<void> {
        return this.turns.stop(turnId, chatId);
    }

    /**
     * .scratch/endings/spec.md, "An Ending the Judge suggests": dismisses the Chat's suggested
     * Ending and stops the Judge suggesting another in this Chat. Refused where the Chat has none.
     */
    @Delete(':chatId/ending')
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    dismissEnding(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.dismissEnding(storyId, chatId);
    }

    /**
     * .scratch/ai-events/spec.md: starts the Sudden event the story proposes now; it runs as an
     * authored one from the next reply. Refused unless it is the proposal the Chat shows.
     */
    @Post(':chatId/event-proposals/:eventId/accept')
    @HttpCode(200)
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    acceptEventProposal(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Id('eventId') eventId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.acceptEventProposal(storyId, chatId, eventId);
    }

    /** Declines the proposal the Chat shows; it never shows again. */
    @Post(':chatId/event-proposals/:eventId/decline')
    @HttpCode(200)
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    declineEventProposal(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Id('eventId') eventId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.declineEventProposal(storyId, chatId, eventId);
    }

    /**
     * Rewrites a Message, deletes every Message after it and rolls back the changes they
     * caused. A User Message gets a fresh reply (on a failed turn the error is the
     * gateway's); an AI Message is re-split from its `@Name:` text, judged again, and no
     * turn runs.
     */
    @Patch(':chatId/messages/:messageId')
    @StopsWatch()
    @ApiOkResponse({ type: EditMessageResponseBodyDTO })
    @ApiProduces('application/json', 'text/event-stream')
    editMessage(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('messageId') messageId: number,
        @Body() body: EditMessageRequestBodyDTO,
        @Req() request: Request,
        @Res() response: Response,
    ): Promise<void> {
        return answerTurn<EditMessageResponseBodyDTO>(request, response, 200, this.turns, chatId, (stream) =>
            this.chatManager.editMessage(storyId, chatId, messageId, body.text, stream, body.nudgeCharacterId, body.cue),
        );
    }

    /**
     * Spec: "Regenerate". Writes the Chat's newest AI Message again: its changes are rolled
     * back and the turn runs again (the User Message's turn, or a Continue); the new reply goes
     * into the same Message as its last Reply version, and the replaced one is kept. Answers
     * with the rollback counts like an edit. On a failed turn the error is the gateway's, and
     * the Message keeps the reply it had, judged and extracted from again.
     */
    @Post(':chatId/messages/:messageId/regenerate')
    @StopsWatch()
    @ApiOkResponse({ type: EditMessageResponseBodyDTO })
    @ApiProduces('application/json', 'text/event-stream')
    regenerate(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('messageId') messageId: number,
        @Body() body: TurnRequestBodyDTO,
        @Req() request: Request,
        @Res() response: Response,
    ): Promise<void> {
        return answerTurn<EditMessageResponseBodyDTO>(request, response, 200, this.turns, chatId, (stream) =>
            this.chatManager.regenerateMessage(storyId, chatId, messageId, stream, body?.nudgeCharacterId, body?.cue),
        );
    }

    /**
     * Shows another Reply version of the newest AI Message (.scratch/swipe/spec.md): the shown
     * one's changes are rolled back and both background calls run on the chosen one. Answers
     * like an AI Message edit; the version already shown changes nothing.
     */
    @Put(':chatId/messages/:messageId/version')
    @StopsWatch()
    @ApiOkResponse({ type: EditMessageResponseBodyDTO })
    chooseVersion(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('messageId') messageId: number,
        @Body() body: ChooseReplyVersionRequestBodyDTO,
    ): Promise<EditMessageResponseBodyDTO> {
        return this.chatManager.chooseReplyVersion(storyId, chatId, messageId, body.version);
    }

    /**
     * Spec: .scratch/branch/spec.md. A new Chat, "<title> (branch)", holding this Chat's Messages
     * up to and including this one (up to the one before it, for a User Message, whose text comes
     * back as `draft`) with everything the Chat knew there. The source is not touched, and no
     * model is called.
     */
    @Post(':chatId/messages/:messageId/branch')
    @ApiCreatedResponse({ type: BranchResponseBodyDTO })
    branch(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('messageId') messageId: number,
    ): Promise<BranchResponseBodyDTO> {
        return this.chatManager.branchChat(storyId, chatId, messageId);
    }

    /**
     * Spec: .scratch/documents/spec.md, "Documents in play": the Document passages the last turn
     * used, or that its search failed. No model call.
     */
    @Get(':chatId/documents')
    @ApiOkResponse({ type: DocumentsInPlayResponseBodyDTO })
    documentsInPlay(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<DocumentsInPlayResponseBodyDTO> {
        return this.chatManager.documentsInPlay(storyId, chatId);
    }

    /** Spec: "Lore in play": the Lore entries a turn would send now, for the Memory drawer. */
    @Get(':chatId/lore')
    @ApiOkResponse({ type: LoreInPlayResponseBodyDTO })
    loreInPlay(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<LoreInPlayResponseBodyDTO> {
        return this.chatManager.loreInPlay(storyId, chatId);
    }

    /** Spec: "Dashboard (read-only)". Bonds with history, Arc steps, the Scene and background status. */
    @Get(':chatId/dashboard')
    @ApiOkResponse({ type: ChatDashboardResponseBodyDTO })
    dashboard(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatDashboardResponseBodyDTO> {
        return this.chatManager.dashboard(storyId, chatId);
    }

    /** Runs the failed Bond, Arc and Scene judge of the latest AI Message again, and only that. */
    @Post(':chatId/messages/:messageId/judge')
    @HttpCode(200)
    @ApiOkResponse({ type: ChatDashboardResponseBodyDTO })
    retryJudge(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('messageId') messageId: number,
    ): Promise<ChatDashboardResponseBodyDTO> {
        return this.chatManager.retryJudge(storyId, chatId, messageId);
    }

    /** Runs the failed Memory extraction of the latest AI Message again, and only that. */
    @Post(':chatId/messages/:messageId/memory')
    @HttpCode(200)
    @ApiOkResponse({ type: ChatDashboardResponseBodyDTO })
    retryExtraction(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('messageId') messageId: number,
    ): Promise<ChatDashboardResponseBodyDTO> {
        return this.chatManager.retryExtraction(storyId, chatId, messageId);
    }

    /**
     * Spec: "Suggested replies". Three things the user might write next (an action, a line of
     * speech and a bold move), written as the worn identity. Nothing is stored in the Chat.
     * Refused while a turn is in flight or text credit is out; it never waits for the
     * previous reply's background calls.
     */
    @Post(':chatId/suggestions')
    @HttpCode(200)
    @ApiOkResponse({ type: SuggestionsResponseBodyDTO })
    async suggestions(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<SuggestionsResponseBodyDTO> {
        return { suggestions: await this.chatManager.suggestReplies(storyId, chatId) };
    }

    /**
     * .scratch/write-for-me/spec.md: the user's next Message, written in English as the worn
     * identity from the composer's draft, or from nothing. Nothing is stored in the Chat.
     * Refused while a turn is in flight or text credit is out, as Suggested replies are.
     */
    @Post(':chatId/write-for-me')
    @HttpCode(200)
    @ApiOkResponse({ type: WriteForMeResponseBodyDTO })
    async writeForMe(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Body() body: WriteForMeRequestBodyDTO,
    ): Promise<WriteForMeResponseBodyDTO> {
        return { text: await this.chatManager.writeForMe(storyId, chatId, body.draft) };
    }

    /**
     * .scratch/write-for-me/spec.md, "Thai reading": the Message's stored text in Thai, from the
     * background model. A text already read is answered from what was kept, with no call.
     */
    @Post(':chatId/messages/:messageId/thai-reading')
    @HttpCode(200)
    @ApiOkResponse({ type: ThaiReadingResponseBodyDTO })
    thaiReading(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('messageId') messageId: number,
    ): Promise<ThaiReadingResponseBodyDTO> {
        return this.chatManager.thaiReading(storyId, chatId, messageId);
    }

    /** .scratch/diary/spec.md: every Diary entry of the Chat, newest first. No model call. */
    @Get(':chatId/diary')
    @ApiOkResponse({ type: DiaryResponseBodyDTO })
    async diary(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<DiaryResponseBodyDTO> {
        return { entries: await this.chatManager.diary(storyId, chatId) };
    }

    /**
     * .scratch/diary/spec.md: asks a Character for a Diary entry about the story since their last
     * one, written by the play model and kept. Refused when they already wrote one at the Chat's
     * newest AI Message, while a turn is in flight or with text credit out.
     */
    @Post(':chatId/characters/:characterId/diary')
    @ApiCreatedResponse({ type: DiaryEntryResponseBodyDTO })
    writeDiaryEntry(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('characterId') characterId: number,
    ): Promise<DiaryEntryResponseBodyDTO> {
        return this.chatManager.writeDiaryEntry(storyId, chatId, characterId);
    }

    /** Deletes one Diary entry. */
    @Delete(':chatId/diary/:entryId')
    @HttpCode(204)
    @ApiNoContentResponse()
    deleteDiaryEntry(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Id('entryId') entryId: number): Promise<void> {
        return this.chatManager.deleteDiaryEntry(storyId, chatId, entryId);
    }

    /** Clears every Message and copies the current Opening in again; title and identity stay. */
    @Post(':chatId/reset')
    @StopsWatch()
    @HttpCode(200)
    @ApiOkResponse({ type: ChatResponseBodyDTO })
    reset(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatResponseBodyDTO> {
        return this.chatManager.resetChat(storyId, chatId);
    }
}

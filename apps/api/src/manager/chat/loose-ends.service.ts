import { Injectable } from '@nestjs/common';

import { ChatNotFoundError, LooseEndWithoutTextError, TooManyLooseEndsError } from '../../errors/chat.errors.js';
import { StoryNotFoundError } from '../../errors/story.errors.js';
import { ChatModelService } from '../../model/chat/chat.service.js';
import { LedgerModelService } from '../../model/ledger/ledger.service.js';
import { StoryModelService } from '../../model/story/story.service.js';
import { LOOSE_MAX, looseEndsState, userLooseChange, type LooseState } from './details/loose-ends.js';
import { ChatManagerService } from './chat.service.js';
import type { ChatDetail } from './chat.service.js';

/**
 * The user's own loose end (.scratch/open-threads/spec.md): added, marked or deleted in the Loose
 * ends sheet, as the user's own person met is in the People met sheet. A record with no Message,
 * so no rewind takes it away; like the facts it takes no turn lock.
 *
 * A service of its own, in a file of its own, mirroring PeopleMetService: the owner may later
 * move this beside `setPerson` in chat.service.ts.
 */
@Injectable()
export class LooseEndsService {
    constructor(
        private readonly storyModel: StoryModelService,
        private readonly chatModel: ChatModelService,
        private readonly ledger: LedgerModelService,
        private readonly chats: ChatManagerService,
    ) {}

    async setLooseEnd(
        storyId: number,
        chatId: number,
        given: { text: string; state?: LooseState; remove?: boolean },
    ): Promise<ChatDetail> {
        const story = await this.storyModel.findFull(storyId);
        if (!story) throw new StoryNotFoundError();
        const chat = await this.chatModel.findWithMessages(chatId);
        if (!chat || chat.storyId !== storyId) throw new ChatNotFoundError();
        const change = userLooseChange(looseEndsState(await this.ledger.detailChangesOf(chat.id)).loose, given);
        if (change === 'no-text') throw new LooseEndWithoutTextError();
        if (change === 'full') throw new TooManyLooseEndsError(LOOSE_MAX);
        if (change !== 'unchanged') await this.ledger.setUserLoose(chat.id, change.value);
        return this.chats.getChat(storyId, chatId);
    }
}

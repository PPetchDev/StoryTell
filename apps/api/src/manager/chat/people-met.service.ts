import { Injectable } from '@nestjs/common';

import { ChatNotFoundError, NotAPersonMetError, PersonWithoutNameError, TooManyPeopleError } from '../../errors/chat.errors.js';
import { StoryNotFoundError } from '../../errors/story.errors.js';
import { ChatModelService } from '../../model/chat/chat.service.js';
import { LedgerModelService } from '../../model/ledger/ledger.service.js';
import { StoryModelService } from '../../model/story/story.service.js';
import { wornIdentity } from './identity.js';
import { PEOPLE_MAX, peopleState, userPersonChange } from './details/people.js';
import { ChatManagerService } from './chat.service.js';
import type { ChatDetail } from './chat.service.js';

/**
 * The user's own person met (.scratch/people-met/spec.md): added, changed or deleted in the People
 * met sheet, as the user's own Item is in the Items sheet. A record with no Message, so no rewind
 * takes it away; like the facts it takes no turn lock.
 *
 * A service of its own, in a file of its own, only because chat.service.ts is the owner's work in
 * progress: the owner may later move this beside `setItem` there, as the spec mirrors Items.
 */
@Injectable()
export class PeopleMetService {
    constructor(
        private readonly storyModel: StoryModelService,
        private readonly chatModel: ChatModelService,
        private readonly ledger: LedgerModelService,
        private readonly chats: ChatManagerService,
    ) {}

    async setPerson(
        storyId: number,
        chatId: number,
        given: { name: string; who?: string; remove?: boolean },
    ): Promise<ChatDetail> {
        const story = await this.storyModel.findFull(storyId);
        if (!story) throw new StoryNotFoundError();
        const chat = await this.chatModel.findWithMessages(chatId);
        if (!chat || chat.storyId !== storyId) throw new ChatNotFoundError();
        const identity = wornIdentity(story, chat);
        const change = userPersonChange(peopleState(await this.ledger.detailChangesOf(chat.id)).people, given, {
            identityName: identity.name,
            cast: story.characters.map((character) => character.name),
        });
        if (change === 'no-name') throw new PersonWithoutNameError();
        if (change === 'cast') throw new NotAPersonMetError();
        if (change === 'full') throw new TooManyPeopleError(PEOPLE_MAX);
        if (change !== 'unchanged') await this.ledger.setUserPerson(chat.id, change.value);
        return this.chats.getChat(storyId, chatId);
    }
}

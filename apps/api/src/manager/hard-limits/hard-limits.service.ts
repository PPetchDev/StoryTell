import { Injectable } from '@nestjs/common';

import { AccountModelService } from '../../model/account/account.service.js';

/**
 * The current Account's Hard limits (.scratch/hard-limits/spec.md): things the user forbids the
 * Narrator to write, in every Story the Account owns. Takes no turn lock and never waits for
 * background calls: a turn being written finishes with the text it started with.
 */
@Injectable()
export class HardLimitsManagerService {
    constructor(private readonly accounts: AccountModelService) {}

    /** The current Account's text; empty when none. Read fresh: the Owner held in memory may be older. */
    async get(): Promise<string> {
        const account = await this.accounts.findById(this.accounts.currentId());
        return account?.hardLimits ?? '';
    }

    /** Trims the text and saves it on the current Account; whitespace only saves as empty. Answers what was saved. */
    async set(text: string): Promise<string> {
        await this.accounts.setHardLimits(this.accounts.currentId(), text.trim());
        return this.get();
    }
}

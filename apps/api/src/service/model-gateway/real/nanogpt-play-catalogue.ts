import { Logger } from '@nestjs/common';

import { NanoGptPlayList, NanoGptPlayModel } from '../play-providers.js';
import { CATALOGUE_TTL_MS } from './image-catalogue.js';

/** A list that could not be read is tried again after five minutes. */
const FAILED_RETRY_MS = 5 * 60 * 1000;

/** What a saved NanoGPT model is found to be: listed, gone from a list that was read, or unknown while no list could be read. */
export type NanoGptPlayLookup = { found: NanoGptPlayModel } | { gone: true } | { unknown: true };

/**
 * NanoGPT's subscription text models (.scratch/task-model-routes/spec.md, "Text"), read from its free
 * list and kept an hour, as the image lists are. A read that fails keeps the last list it had.
 */
export class NanoGptPlayCatalogue {
    private readonly logger = new Logger(NanoGptPlayCatalogue.name);
    private fetched: { at: number; failed: boolean; models: Map<string, NanoGptPlayModel> } | undefined;
    private loading: Promise<void> | undefined;

    constructor(
        private readonly deps: {
            list?: () => Promise<NanoGptPlayModel[]>;
            now?: () => number;
        },
    ) {}

    /** Every listed model, by name, with when the list was read. */
    async list(): Promise<NanoGptPlayList> {
        await this.fresh();
        const models = [...(this.fetched?.models.values() ?? [])].sort((a, b) => a.name.localeCompare(b.name));
        return {
            models,
            status: {
                listFetchedAt: this.fetched && !this.fetched.failed ? new Date(this.fetched.at).toISOString() : null,
                listFailed: this.fetched?.failed ?? false,
            },
        };
    }

    async lookup(id: string): Promise<NanoGptPlayLookup> {
        await this.fresh();
        const found = this.fetched?.models.get(id);
        if (found) return { found };
        // Gone only when a list was read and it is not there; with no list at all, nothing is known.
        return this.fetched && this.fetched.models.size > 0 ? { gone: true } : { unknown: true };
    }

    private now(): number {
        return (this.deps.now ?? Date.now)();
    }

    private async fresh(): Promise<void> {
        const list = this.deps.list;
        if (!list) return;
        const fetched = this.fetched;
        if (fetched && this.now() - fetched.at < (fetched.failed ? FAILED_RETRY_MS : CATALOGUE_TTL_MS)) return;
        this.loading ??= (async () => {
            try {
                const models = await list();
                this.fetched = { at: this.now(), failed: false, models: new Map(models.map((model) => [model.id, model])) };
            } catch (error) {
                this.logger.warn(`Could not read NanoGPT's text models (${(error as Error).message}); keeping the last list read.`);
                this.fetched = { at: this.now(), failed: true, models: this.fetched?.models ?? new Map() };
            } finally {
                this.loading = undefined;
            }
        })();
        await this.loading;
    }
}

import { Injectable } from '@nestjs/common';

import { ModelGateway, ServedFor } from '../../../service/model-gateway/model-gateway.js';
import { BOND_STRETCH_ASKS, BondStretchAnswer, BondStretchInput, buildBondStretchPrompt, parseBondStretch } from './bond-stretch.js';

/**
 * Bonds over a stretch (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md): a separate
 * Bond-only background call, asked three times in parallel over the same stretch. Only what at
 * least two answers agree on reaches the ledger, so an answer that would differ from one ask to
 * the next is not kept. It only writes: the Chat manager decides when, and keeps it.
 */
@Injectable()
export class BondStretchManagerService {
    constructor(private readonly gateway: ModelGateway) {}

    /**
     * Asks the stretch call BOND_STRETCH_ASKS times at once. An ask that fails or cannot be read
     * is null; the manager keeps a change only when at least two readable answers agree on it.
     */
    async write(
        input: BondStretchInput,
        servedFor: ServedFor,
    ): Promise<{ answers: Array<BondStretchAnswer | null>; model: string; errors: number }> {
        const prompt = buildBondStretchPrompt(input);
        type Outcome = { result: { text: string; model: string } } | { error: unknown };
        const outcomes = await Promise.all(
            Array.from({ length: BOND_STRETCH_ASKS }, async (): Promise<Outcome> => {
                try {
                    const result = await this.gateway.completeText({
                        kind: 'bond_stretch',
                        messages: prompt.messages,
                        maxTokens: prompt.maxTokens,
                        json: true,
                        servedFor,
                    });
                    return { result: { text: result.text, model: result.model } };
                } catch (error) {
                    return { error };
                }
            }),
        );
        const first = outcomes.find((outcome): outcome is { result: { text: string; model: string } } => 'result' in outcome);
        const answers = outcomes.map((outcome) => {
            if (!('result' in outcome)) return null;
            try {
                return parseBondStretch(outcome.result.text);
            } catch {
                return null;
            }
        });
        return { answers, model: first?.result.model ?? 'unknown', errors: outcomes.filter((outcome) => !('result' in outcome)).length };
    }
}

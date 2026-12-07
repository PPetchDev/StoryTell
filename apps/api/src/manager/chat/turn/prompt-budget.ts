import { isPlayModel, PLAY_MODEL_CATALOGUE } from '../../../service/model-gateway/model-gateway.js';
import { TURN_PROMPT_TOKEN_BUDGET } from './prompt.js';

/**
 * The most estimated tokens a play model's prompts may take: the turn, Suggested replies, Write for me,
 * and the Story so far's reckoning of what the turn will hold. TURN_PROMPT_TOKEN_BUDGET, or less for a
 * model that reads less (.scratch/kyrune-provider/spec.md, "Context"). A model no longer in the
 * catalogue gets TURN_PROMPT_TOKEN_BUDGET.
 */
export function promptBudgetFor(playModel: string): number {
    const own = isPlayModel(playModel) ? PLAY_MODEL_CATALOGUE[playModel].promptTokenBudget : undefined;
    return Math.min(own ?? TURN_PROMPT_TOKEN_BUDGET, TURN_PROMPT_TOKEN_BUDGET);
}

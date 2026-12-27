import type { CreditBalance } from '../model-gateway.js';

/**
 * How old a balance may be and still let a turn in while it is read again beside it. Only what this app
 * spent is counted against it, so what another program spends on the same key goes unseen this long at most.
 */
export const KNOWN_CREDIT_MS = 10 * 60_000;

/** A known balance this near zero is read again and waited for: above the dearest turn on record ($0.30). */
export const CREDIT_ROOM_USD = 0.5;

/**
 * The same for a Weekly allowance, in tokens: above the largest turn on record (365,000) and the busiest
 * ten minutes (951,000).
 */
export const CREDIT_ROOM_TOKENS = 1_000_000;

interface Spent {
    usd: number;
    tokens: number;
}

/**
 * The last balance each text host told (.scratch/speed/issues/06-the-balance-at-send.md), less what the
 * app spent since that reading began. Every call counts against every host, whichever served it: too
 * much counted only means a wait. An unknown reading is never kept, nor does it replace a known one.
 */
export class KnownCredit {
    private readonly known = new Map<string, { readAt: number; balance: CreditBalance; before: Spent }>();
    private spent: Spent = { usd: 0, tokens: 0 };

    count(record: { costUsd: number; promptTokens: number | null }): void {
        this.spent = { usd: this.spent.usd + record.costUsd, tokens: this.spent.tokens + (record.promptTokens ?? 0) };
    }

    /** Call as a reading begins; what it returns keeps the balance once it is told. */
    begin(host: string, readAt: number): (balance: CreditBalance) => void {
        const before = this.spent;
        return (balance) => {
            if (balance.remainingUsd === null && !balance.weeklyAllowance) return;
            // A slow reading never takes the place of one that began after it.
            if ((this.known.get(host)?.readAt ?? -Infinity) > readAt) return;
            this.known.set(host, { readAt, balance, before });
        };
    }

    /** Whether the host's known balance is recent and well above the point where a turn is refused. */
    hasRoom(host: string, now: number): boolean {
        const known = this.known.get(host);
        if (!known || now - known.readAt > KNOWN_CREDIT_MS) return false;
        const { remainingUsd, weeklyAllowance } = known.balance;
        if (remainingUsd !== null) return remainingUsd - (this.spent.usd - known.before.usd) > CREDIT_ROOM_USD;
        if (!weeklyAllowance || weeklyAllowance.usedUp) return false;
        return weeklyAllowance.limitTokens - weeklyAllowance.usedTokens - (this.spent.tokens - known.before.tokens) > CREDIT_ROOM_TOKENS;
    }
}

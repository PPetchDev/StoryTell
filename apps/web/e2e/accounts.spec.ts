import { expect, test } from '@playwright/test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { startApi, stopApi } from './harness/api-server';

// .scratch/accounts/spec.md: "e2e". The shared API restarts with Supabase sign-in for this file only.
// A local server publishes a test key as the Supabase JWKS; the test signs Members' tokens with it,
// so no test reaches Supabase.
const OWNER_PASSWORD = 'lantern-keeper-1890';
let jwksServer: Server;
let supabaseUrl: string;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;

async function memberToken(email: string): Promise<string> {
    return new SignJWT({ role: 'authenticated', is_anonymous: false, email, app_metadata: { provider: 'google', providers: ['google'] } })
        .setProtectedHeader({ alg: 'ES256', kid: 'e2e-key' })
        .setSubject(randomUUID())
        .setIssuer(`${supabaseUrl}/auth/v1`)
        .setAudience('authenticated')
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(keys.privateKey);
}

test.beforeAll(async () => {
    keys = await generateKeyPair('ES256');
    const jwks = JSON.stringify({ keys: [{ ...(await exportJWK(keys.publicKey)), kid: 'e2e-key', alg: 'ES256', use: 'sig' }] });
    jwksServer = createServer((request, response) => {
        if (request.url === '/auth/v1/.well-known/jwks.json') response.writeHead(200, { 'Content-Type': 'application/json' }).end(jwks);
        else response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
    supabaseUrl = `http://127.0.0.1:${(jwksServer.address() as AddressInfo).port}`;
    await stopApi();
    await startApi({
        LOGIN_PASSWORD: OWNER_PASSWORD,
        SESSION_SECRET: 'e2e-session-secret-'.repeat(3),
        SUPABASE_URL: supabaseUrl,
        SUPABASE_ANON_KEY: 'e2e-anon-key',
        OWNER_EMAIL: 'owner@example.com',
    });
});

test.afterAll(async () => {
    // Back to the plain API for the files after this one.
    await stopApi();
    await startApi();
    await new Promise((resolve) => jwksServer.close(resolve));
});

test('the Owner adds a Member, who signs in to an empty Story list and never sees the Owner\'s Stories or settings', async ({ page, browser }) => {
    // The sign-in screen offers Google and email first, the owner password behind a link.
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await page.getByRole('button', { name: 'Owner password' }).click();
    await page.getByLabel('Owner password').fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

    const created = await page.request.post('/api/stories', { data: { title: 'Owner Secret Tale' } });
    expect(created.ok()).toBe(true);
    const ownerStoryId = (await created.json()).id as number;
    // The files after this one expect the Owner's Story list empty.
    try {
        // Signing out is the last group, under the Owner's settings for everyone (audit M14).
        await expect(page.getByRole('heading', { level: 2 })).toHaveText(['This device', 'Your writing', 'Owner · for everyone', 'Account']);
        await expect(page.getByRole('region', { name: 'Account' }).getByRole('button', { name: 'Sign out' })).toBeVisible();

        const people = page.getByRole('list', { name: 'People' });
        await expect(people.getByRole('listitem', { name: 'owner@example.com' })).toContainText('Owner');
        const addForm = page.getByRole('form', { name: 'Add a person' });
        await addForm.getByLabel('Email').fill('rin@example.com');
        await addForm.getByLabel('Cap (USD)').fill('2.50');
        await addForm.getByRole('button', { name: 'Add' }).click();
        await expect(people.getByRole('listitem', { name: 'rin@example.com' })).toContainText('Member, not signed in yet');
        await expect(people.getByRole('listitem', { name: 'rin@example.com' })).toContainText('$2.50');

        // The Member, on a device of their own, signs in with a Supabase token.
        const memberContext = await browser.newContext();
        const member = await memberContext.newPage();
        const signedIn = await memberContext.request.post('/api/auth/supabase', { data: { accessToken: await memberToken('rin@example.com') } });
        expect(signedIn.status()).toBe(204);

        await member.goto('/');
        await expect(member.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();
        await expect(member.getByText('Owner Secret Tale')).toHaveCount(0);
        expect((await memberContext.request.get(`/api/stories/${ownerStoryId}`)).status()).toBe(404);

        await member.goto('/settings');
        await expect(member.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
        await expect(member.getByText('As rin@example.com.')).toBeVisible();
        await expect(member.getByRole('heading', { name: 'Models' })).toHaveCount(0);
        await expect(member.getByRole('heading', { name: 'People' })).toHaveCount(0);
        await expect(member.getByRole('heading', { name: 'Credit' })).toHaveCount(0);
        await expect(member.getByRole('heading', { level: 2 })).toHaveText(['This device', 'Your writing', 'Account']);

        await member.goto('/usage');
        await expect(member.getByRole('heading', { name: 'Your Monthly cap' })).toBeVisible();
        await expect(member.getByText('$0.00 of $2.50')).toBeVisible();
        await expect(member.getByText('Remaining credit')).toHaveCount(0);
        await expect(member.getByRole('link', { name: /in Settings$/ })).toHaveCount(0);

        // Back on the Owner's device, the Member shows as signed in.
        await page.reload();
        await expect(people.getByRole('listitem', { name: 'rin@example.com' })).toContainText(/Member ·/);
        await memberContext.close();
    } finally {
        await page.request.delete(`/api/stories/${ownerStoryId}`);
    }
});

test('an email not on the People list is told so', async ({ browser }) => {
    const context = await browser.newContext();
    const refused = await context.request.post('/api/auth/supabase', { data: { accessToken: await memberToken('stranger@example.com') } });
    expect(refused.status()).toBe(403);
    expect((await refused.json()).error.message).toContain("isn't on this Storytell's People list");
    await context.close();
});

test('signing out leaves no Unsent text on the device (.scratch/keep-a-half-written-message/spec.md)', async ({ page }) => {
    const signIn = async () => {
        await page.goto('/settings');
        await page.getByRole('button', { name: 'Owner password' }).click();
        await page.getByLabel('Owner password').fill(OWNER_PASSWORD);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    };
    await signIn();
    const created = await page.request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    try {
        await page.request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse, 1890s.', opening: 'The lamp went out.\n\n@Mira: Boots off.' } });
        await page.request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
        await page.request.post(`/api/stories/${storyId}/characters`, {
            data: { name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' },
        });
        const chatId = (await (await page.request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
        const box = page.getByRole('form', { name: 'Composer' }).getByRole('textbox', { name: 'Write as Ash' });

        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await box.fill('A theory about Mira');
        await page.reload();
        await expect(box).toHaveValue('A theory about Mira');

        await page.goto('/settings');
        await page.getByRole('region', { name: 'Account' }).getByRole('button', { name: 'Sign out' }).click();
        await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
        await signIn();
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await expect(box).toBeVisible();
        await expect(box).toHaveValue('');
    } finally {
        await page.request.delete(`/api/stories/${storyId}`);
    }
});

test('signing out leaves no words of a lost Send, though another tab holds them with more typed under', async ({ page }) => {
    const signIn = async () => {
        await page.goto('/settings');
        await page.getByRole('button', { name: 'Owner password' }).click();
        await page.getByLabel('Owner password').fill(OWNER_PASSWORD);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    };
    await signIn();
    const storyId = (await (await page.request.post('/api/stories', { data: { title: 'The Lighthouse' } })).json()).id as number;
    try {
        await page.request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse, 1890s.', opening: 'The lamp went out.\n\n@Mira: Boots off.' } });
        await page.request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
        await page.request.post(`/api/stories/${storyId}/characters`, {
            data: { name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' },
        });
        const chatId = (await (await page.request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
        const composer = page.getByRole('form', { name: 'Composer' });
        const box = composer.getByRole('textbox', { name: 'Write as Ash' });

        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await page.route('**/api/stories/*/chats/*/messages', (route) => route.abort('connectionrefused'));
        await page.route('**/api/stories/*/chats/*/turns/**', (route) => route.abort('connectionrefused'));
        await box.fill('A theory about Mira');
        await composer.getByRole('button', { name: 'Send' }).click();
        await expect(box).toHaveValue('');
        await page.reload();
        await expect(box).toHaveValue('A theory about Mira');

        const other = await page.context().newPage();
        await other.goto(`/stories/${storyId}/chats/${chatId}`);
        const otherBox = other.getByRole('form', { name: 'Composer' }).getByRole('textbox', { name: 'Write as Ash' });
        await expect(otherBox).toHaveValue('A theory about Mira');
        await otherBox.fill('A theory about Mira\n\nprivate words under it');

        await page.goto('/settings');
        await page.getByRole('region', { name: 'Account' }).getByRole('button', { name: 'Sign out' }).click();
        await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
        await signIn();
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await expect(box).toBeVisible();
        // Time for a late write from the other tab to be read back, if there is one.
        await page.waitForTimeout(1_000);
        await page.reload();
        await expect(box).toHaveValue('');
        // Nothing in either store of this tab: words left there would not always show in the composer.
        expect(await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) => key.startsWith('storytell:unsent:')))).toEqual([]);
    } finally {
        await page.request.delete(`/api/stories/${storyId}`);
    }
});

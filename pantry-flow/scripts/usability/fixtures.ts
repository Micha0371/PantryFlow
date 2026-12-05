import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { localStack, fixtures, cleanup, emails } from '../../tests/integration/local-stack';
const { evaluate } = require('./oracle.cjs');
const { scenarios, existingRunPath, localVerifyLink, localAppTarget, shellQuote } = require('./core.cjs');
const NEW_PASSWORD = 'PF-new-local-test-5512!'; // synthetic local scenario I only
const PANTRY25: [
    string,
    string,
    string
][] = [
    ['Milk', 'dairy', 'in_stock'], ['Butter', 'dairy', 'in_stock'], ['Yogurt', 'dairy', 'low'], ['Cheese', 'dairy', 'in_stock'],
    ['Eggs', 'protein', 'in_stock'], ['Bread', 'grains', 'in_stock'], ['Rice', 'grains', 'in_stock'], ['Pasta', 'grains', 'in_stock'],
    ['Flour', 'grains', 'low'], ['Sugar', 'condiments', 'in_stock'], ['Salt', 'condiments', 'in_stock'], ['Olive oil', 'condiments', 'in_stock'],
    ['Coffee', 'beverages', 'in_stock'], ['Tea', 'beverages', 'in_stock'], ['Tomatoes', 'produce', 'in_stock'], ['Onions', 'produce', 'in_stock'],
    ['Potatoes', 'produce', 'in_stock'], ['Apples', 'produce', 'in_stock'], ['Bananas', 'produce', 'in_stock'], ['Carrots', 'produce', 'in_stock'],
    ['Frozen peas', 'frozen', 'in_stock'], ['Ice cream', 'frozen', 'in_stock'], ['Canned tomatoes', 'canned', 'in_stock'],
    ['Toilet paper', 'personal', 'in_stock'], ['Dish soap', 'cleaning', 'in_stock'],
];
// The child receives an opaque run ID, never a caller-selected filesystem path.
let directory: string;
function fixtureDirectory(runId: string): string {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(runId))
        throw new Error('Invalid run ID');
    return existingRunPath(runId);
}
const read = async (name: string) => JSON.parse(await fs.readFile(path.join(directory, name), 'utf8'));
const write = async (name: string, value: unknown) => {
    const target = path.join(directory, name);
    await fs.writeFile(target + '.tmp', JSON.stringify(value, null, 2), { mode: 0o600 });
    await fs.rename(target + '.tmp', target);
};
type Person = {
    id: string;
    household: string;
};
async function snapshot(stack: ReturnType<typeof localStack>, people: Person[]) {
    const pairs = await Promise.all(people.map(async (person, index) => {
        const [pantry, shopping, profile] = await Promise.all([
            stack.admin.from('pantry_items').select('*').eq('household_id', person.household).order('id'),
            stack.admin.from('pantry_shopping_items').select('*').eq('household_id', person.household).order('id'),
            stack.admin.from('profiles').select('language').eq('id', person.id).single(),
        ]);
        assert.equal(pantry.error, null);
        assert.equal(shopping.error, null);
        assert.equal(profile.error, null);
        return [index === 0 ? 'alice' : 'bob', { pantry: pantry.data, shopping: shopping.data, language: profile.data.language }];
    }));
    return Object.fromEntries(pairs);
}
function pantryRows(alice: Person, weekly: boolean) {
    return PANTRY25.map(([name, category, initial]) => {
        let status = initial;
        if (weekly && name === 'Coffee')
            status = 'low';
        if (weekly && name === 'Ice cream')
            status = 'out';
        return { household_id: alice.household, created_by: alice.id, name, category, status };
    });
}
async function seedShopping(alice: Awaited<ReturnType<typeof fixtures>>[number], mode: string) {
    if (mode === 'lastweek') {
        const rows = ['Milk', 'Bread', 'Eggs', 'Butter', 'Bananas', 'Coffee', 'Tomatoes', 'Yogurt'].map(name => ({ household_id: alice.household, created_by: alice.id, name }));
        assert.equal((await alice.client.from('pantry_shopping_items').insert(rows)).error, null);
    }
    if (mode === 'filters') {
        const items = [['Milk', 'dairy'], ['Cheese', 'dairy'], ['Yogurt', 'dairy'], ['Butter', 'dairy'], ['Bananas', 'produce'], ['Tomatoes', 'produce'], ['Apples', 'produce'], ['Coffee', 'beverages'], ['Bread', 'grains'], ['Pasta', 'grains'], ['Dish soap', 'cleaning'], ['Toilet paper', 'personal']];
        const rows = items.map(([name, category]) => ({ household_id: alice.household, created_by: alice.id, name, category }));
        assert.equal((await alice.client.from('pantry_shopping_items').insert(rows)).error, null);
    }
}
async function seed() {
    const config = await read('run.json'), stack = localStack(), people = await fixtures(stack), [alice, bob] = people;
    const mode = scenarios[config.scenario].seed;
    if (mode !== 'empty') {
        assert.equal((await alice.client.from('pantry_items').insert(pantryRows(alice, ['weekly', 'weekly-de', 'filters'].includes(mode)))).error, null);
    }
    await seedShopping(alice, mode);
    if (mode === 'weekly-de')
        assert.equal((await alice.client.from('profiles').update({ language: 'de' }).eq('id', alice.id)).error, null);
    await Promise.all(['pantry_items', 'pantry_shopping_items'].map(async (table) => {
        assert.equal((await bob.client.from(table).insert({ household_id: bob.household, created_by: bob.id, name: 'Other household sentinel' })).error, null);
    }));
    await write('people.json', people.map(p => ({ id: p.id, household: p.household })));
    await write('baseline.json', await snapshot(stack, people));
}
async function verify() {
    const config = await read('run.json'), stack = localStack(), after = await snapshot(stack, await read('people.json'));
    if (config.scenario === 'I') {
        const client = stack.client();
        const login = await client.auth.signInWithPassword({ email: emails[0], password: NEW_PASSWORD });
        after.newPasswordAccepted = !login.error && !!login.data.session;
        if (login.data.session)
            await client.auth.signOut({ scope: 'local' });
    }
    await write('after.json', after);
    await write('verification.json', evaluate(config.scenario, await read('baseline.json'), after));
}
const mailpit = 'http://127.0.0.1:54324';
async function get(url: string) {
    const result = await fetch(url, { signal: AbortSignal.timeout(10000) });
    assert.ok(result.ok);
    return result.json();
}
async function messages() { return ((await get(mailpit + '/api/v1/messages')).messages || []) as any[]; }
async function mark() { await write('mail.json', { seen: (await messages()).map(m => m.ID), resolved: {} }); }
async function resolveMessage(message: any, state: any) {
    if (state.seen.includes(message.ID) || message.ID in state.resolved || !message.To?.some((t: any) => t.Address === emails[0]))
        return;
    const full = await get(mailpit + '/api/v1/message/' + encodeURIComponent(message.ID));
    const raw = /href=["']([^"']+)["']/.exec(String(full.HTML || ''))?.[1]?.replaceAll('&amp;', '&');
    if (!raw)
        return;
    const url = localVerifyLink(raw), noticedAt = Date.now();
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
    state.resolved[message.ID] = { target: localAppTarget(response.headers.get('location')), noticedAt, resolved: Date.now() };
    await write('mail.json', state);
    await fs.appendFile(path.join(directory, 'mail-timing.jsonl'), JSON.stringify({ noticedAt, resolvedAt: Date.now(), targetResolved: !!state.resolved[message.ID].target }) + '\n');
}
async function watch() {
    const state = await read('mail.json'), inbox = await messages();
    // Resolve sequentially: every message updates the same private state file.
    await inbox.reduce((previous, message) => previous.then(() => resolveMessage(message, state)), Promise.resolve());
    setTimeout(() => { watch().catch(fail); }, 500);
}
async function mail() {
    const state = await read('mail.json');
    const latest = (await messages()).find(m => !state.seen.includes(m.ID) && m.To?.some((t: any) => t.Address === emails[0]));
    if (!latest) {
        console.log('Your inbox has no new emails.');
        return;
    }
    if (process.argv[4] !== 'open') {
        console.log('A new password-reset email is in your inbox. Use mail open to follow its link.');
        return;
    }
    const resolved = state.resolved[latest.ID];
    if (!resolved) {
        console.log('The email is arriving; try again shortly.');
        return;
    }
    if (!resolved.target || Date.now() - resolved.resolved > 240000) {
        await write('mail-harness-error.json', { reason: 'Missing or aged harness-resolved link; do not classify as a product expiry failure.' });
        console.log('The harness cannot open this link reliably. Ask the controller to mark this attempt invalid.');
        return;
    }
    const cfg = await read('run.json');
    // Link values stay in private fixture state and never appear in tool output.
    execFileSync(cfg.adb, ['-s', cfg.serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', shellQuote(localAppTarget(resolved.target))], { stdio: 'ignore', timeout: 15000 });
    console.log('You opened the link in the newest email.');
}
async function main() {
    const command = process.argv[2];
    assert.ok(['seed', 'verify', 'cleanup', 'mark', 'watch', 'mail'].includes(command));
    directory = fixtureDirectory(process.argv[3] || '');
    if (command === 'cleanup') {
        await cleanup(localStack().admin);
        return;
    }
    const operations: Record<string, () => Promise<void>> = { seed, verify, mark, watch, mail };
    await operations[command]();
}
function fail() { console.error('Local usability fixture operation failed; no credential/link values printed.'); process.exitCode = 1; }
main().catch(fail);

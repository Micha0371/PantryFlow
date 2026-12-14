const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const scenarios = require('./scenarios.json');
const appRoot = path.resolve(__dirname, '../..');
const APP = 'com.pantryflow.test';
// Child output is buffered whole. Node's 1 MiB default made long runs lose their logcat
// ("Diagnostic capture failed", run d-19b-dffbce3-1: about 1.35 MB), so allow far more.
const CAPTURE_MAX_BUFFER = 64 * 1024 * 1024;
function capture(exe, args, { encoding = 'utf8', ...options } = {}) {
    return execFileSync(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: CAPTURE_MAX_BUFFER, ...options, encoding: encoding ?? undefined });
}
function runPath(id, root = appRoot, output = process.env.PF_USABILITY_OUT || '.verification/usability') {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id || ''))
        throw new Error('Use a new run ID containing letters, digits, hyphens or underscores');
    const allowed = path.resolve(root, '.verification') + path.sep;
    const base = path.resolve(root, output);
    if (!base.startsWith(allowed))
        throw new Error('Run output must stay under this checkout\'s .verification directory');
    return path.join(base, id);
}
function existingRunPath(id, root = appRoot, output = process.env.PF_USABILITY_OUT || '.verification/usability') {
    const dir = runPath(id, root, output);
    const resolved = fs.realpathSync(dir);
    assertEvidencePath(resolved, root);
    return resolved;
}
function assertEvidencePath(target, root = appRoot) {
    const allowed = fs.realpathSync(path.join(root, '.verification')) + path.sep;
    const resolved = fs.realpathSync(target);
    if (!resolved.startsWith(allowed))
        throw new Error('Unsafe evidence directory');
}
function read(dir, file) { return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); }
function write(dir, file, value) {
    const target = path.join(dir, file), temp = target + '.tmp-' + process.pid;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(temp, target);
}
function append(dir, file, value) { fs.appendFileSync(path.join(dir, file), JSON.stringify(value) + '\n', { mode: 0o600 }); }
function hash(value) { return createHash('sha256').update(value).digest('hex'); }
function elements(tree) {
    const result = [];
    function visit(node, inherited = false) {
        const a = node.$ || {}, enabled = a.enabled !== 'false';
        const interactive = enabled && (a.clickable === 'true' || (a.class || '').endsWith('EditText') || inherited);
        const b = (a.bounds || '').match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
        if (b) {
            const [x1, y1, x2, y2] = b.slice(1).map(Number);
            if (x2 > x1 && y2 > y1 && (a.text || a['content-desc'] || a.clickable === 'true')) {
                result.push({ text: a.password === 'true' ? '[password]' : (a.text || '').trim(), label: a.password === 'true' ? '[password]' : (a['content-desc'] || ''),
                    role: (a.class || '').split('.').pop(), box: [x1, y1, x2, y2], x: Math.floor((x1 + x2) / 2), y: Math.floor((y1 + y2) / 2),
                    enabled, clickable: a.clickable === 'true', selected: a.selected === 'true', checked: a.checked === 'true',
                    focused: a.focused === 'true', interactive });
            }
        }
        for (const child of node.node || [])
            visit(child, interactive);
    }
    for (const node of tree.hierarchy?.node || [])
        visit(node);
    return result;
}
function scrollContainer(tree) {
    // Walk the raw dump: scroll containers often carry no text, so elements() drops them.
    // Rank: scrollable first, then a resource-id (RN testID), then area. On a real dump a full-screen,
    // non-scrollable ScrollView without an ID wraps each tab and would otherwise win by area.
    let best = null;
    const rank = c => [c.scrollable, c.named, c.area];
    const better = (c, b) => { const x = rank(c), y = rank(b); const i = x.findIndex((v, n) => v !== y[n]); return i >= 0 && x[i] > y[i]; };
    function visit(node) {
        const a = node.$ || {}, cls = a.class || '';
        const vertical = cls !== 'android.widget.HorizontalScrollView' && !cls.endsWith('.HorizontalScrollView') &&
            (a.scrollable === 'true' || cls === 'android.widget.ScrollView' || cls.endsWith('RecyclerView') || cls.endsWith('ListView'));
        const b = (a.bounds || '').match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
        if (vertical && b) {
            const [x1, y1, x2, y2] = b.slice(1).map(Number);
            const candidate = { x1, y1, x2, y2, area: (x2 - x1) * (y2 - y1), scrollable: a.scrollable === 'true' ? 1 : 0, named: a['resource-id'] ? 1 : 0 };
            if (x2 > x1 && y2 > y1 && (!best || better(candidate, best))) best = candidate;
        }
        for (const child of node.node || []) visit(child);
    }
    for (const root of tree?.hierarchy?.node || []) visit(root);
    return best;
}
// A vertical path inside the container: start 10% in from the edge the finger leaves, move 36% of the
// screen height, and clamp the end inside the container.
function listPath(c, h, direction) {
    const x = Math.round((c.x1 + c.x2) / 2), inset = Math.round((c.y2 - c.y1) * .1), length = Math.round(h * .36);
    if (direction === 'down') { const y = c.y1 + inset; return { from: [x, y], to: [x, Math.min(y + length, c.y2 - 1)], start: 'list' }; }
    const y = c.y2 - inset;
    return { from: [x, y], to: [x, Math.max(y - length, c.y1 + 1)], start: 'list' };
}
function fixedPath([w, h], [x1, y1, x2, y2]) {
    return { from: [Math.round(w * x1), Math.round(h * y1)], to: [Math.round(w * x2), Math.round(h * y2)], start: 'fixed' };
}
function pullPath(tree, size) {
    const c = scrollContainer(tree);
    return c ? listPath(c, size[1], 'down') : fixedPath(size, [.5, .25, .5, .75]);
}
const SWIPES = { up: [.5, .7, .5, .3], down: [.5, .3, .5, .7], left: [.8, .5, .2, .5], right: [.2, .5, .8, .5] };
// up/down start inside the same container as pull (KAN-297); left/right and screens without one keep the fixed path.
function swipePath(tree, size, direction) {
    if (!Object.hasOwn(SWIPES, direction)) throw new Error('Unknown swipe');
    const c = (direction === 'up' || direction === 'down') && scrollContainer(tree);
    return c ? listPath(c, size[1], direction) : fixedPath(size, SWIPES[direction]);
}
// Disabled countdown text and the system clock do not invalidate otherwise unchanged targets.
function fingerprint(items) { return hash(JSON.stringify(items.filter(e => e.interactive))); }
function assertFresh(state, live) {
    if (!state.observation || state.observation.used || state.observation.fingerprint !== fingerprint(live)) {
        throw new Error('Screen changed or observation was already used. Run screen and inspect the new screenshot before tapping.');
    }
}
function shellQuote(text) { return "'" + text.replaceAll("'", String.raw `'\''`) + "'"; }
function burstScript(x, y, count, interval) {
    if (![x, y, count, interval].every(Number.isInteger) || x < 0 || y < 0 || count < 2 || count > 5 || interval < 0 || interval > 1000)
        throw new Error('Invalid rapid-tap arguments');
    const tap = `input tap ${x} ${y}`;
    const pause = `sleep ${interval / 1000}; `;
    return Array.from({ length: count }, (_, i) => (i ? pause : '') + tap).join('; ');
}
function localVerifyLink(raw) {
    const u = new URL(raw);
    if (u.origin !== 'http://127.0.0.1:54321' || u.pathname !== '/auth/v1/verify' || u.username || u.password || u.hash)
        throw new Error('Refusing non-local verification link');
    return u.href;
}
function localAppTarget(raw) {
    if (!raw)
        return null;
    const u = new URL(raw);
    if (u.protocol !== 'pantryflowtest:' || u.hostname !== 'auth' || !['/reset', '/callback'].includes(u.pathname) || u.username || u.password)
        throw new Error('Refusing non-test app redirect');
    return raw;
}
function sanitizeDiagnostics(log) {
    return log.replace(/pantryflowtest:\/\/[^\s"'<>]+/g, '[local test auth link redacted]');
}
function tapCount(action) {
    if (action.command === 'rapid-tap')
        return action.detail.count;
    return ['tap', 'tapxy'].includes(action.command) ? 1 : 0;
}
function summarize(actions) {
    const dispatched = actions.filter(a => a.outcome !== 'rejected');
    return { commands: actions.length, rejectedCommands: actions.length - dispatched.length,
        taps: dispatched.reduce((n, a) => n + tapCount(a), 0),
        typedCharacters: dispatched.filter(a => a.command === 'type').reduce((n, a) => n + a.detail.chars, 0),
        screenshots: dispatched.filter(a => a.command === 'screen').length, deliberateBursts: dispatched.filter(a => a.command === 'rapid-tap').length,
        elapsedSeconds: actions.length > 1 ? (actions.at(-1).time - actions[0].time) / 1000 : 0 };
}
module.exports = { appRoot, APP, CAPTURE_MAX_BUFFER, capture, scenarios, runPath, existingRunPath, assertEvidencePath, read, write, append, hash, elements, pullPath, swipePath, SWIPES, fingerprint, assertFresh, shellQuote, burstScript, summarize, sanitizeDiagnostics, localVerifyLink, localAppTarget };

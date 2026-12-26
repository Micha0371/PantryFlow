'use strict';
// KAN-104: crash and error reporting with Sentry (owner decisions 2026-11-29: Sentry with EU event
// storage, project "pantryflow", errors only, nothing from test builds). These tests pin the scrubbing,
// the init options, the verification trigger and which build gets which Sentry values.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.cjs');

const root = path.resolve(__dirname, '..');
const scrub = load('lib/crash-scrub.ts');
const reporting = load('lib/crash-reporting.ts', { './crash-scrub': scrub });
const verification = load('lib/crash-verification.ts');
const buildEnv = require('../scripts/sentry-build-env.cjs');

const DSN = 'https://0123456789abcdef0123456789abcdef@o4512512545980416.ingest.de.sentry.io/4512512546177104';
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const ITEM_ID = '9b2f6a1e-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

test('text: e-mail addresses, JWTs, Supabase keys and quoted database values are masked', () => {
  assert.equal(scrub.scrubText('sign-in failed for pf.test.alice@example.com'), 'sign-in failed for [email]');
  assert.equal(scrub.scrubText(`Bearer ${JWT}`), 'Bearer [jwt]');
  assert.equal(scrub.scrubText('key sb_secret_AbCdEf012345 and sb_publishable_XyZ987abc'), 'key [key] and [key]');
  assert.equal(scrub.scrubText('Key (household_id, lower(name))=(9b2f6a1e, oat milk) already exists.'),
    'Key ([redacted]) already exists.');
  assert.equal(scrub.scrubText('plain message'), 'plain message');
});

test('URLs keep origin and path, lose query and fragment, and item ids become :id', () => {
  assert.equal(scrub.scrubUrl(`https://x.supabase.co/rest/v1/pantry_items?name=eq.Oat%20milk&household_id=eq.${ITEM_ID}#frag`),
    'https://x.supabase.co/rest/v1/pantry_items');
  assert.equal(scrub.scrubUrl(`/edit-item/${ITEM_ID}`), '/edit-item/:id');
  assert.equal(scrub.scrubUrl(undefined), undefined);
});

test('breadcrumbs: only navigation and lifecycle survive, scrubbed; console, HTTP and touch are dropped', () => {
  for (const category of ['console', 'xhr', 'fetch', 'http', 'touch', 'ui.click', 'ui.input']) {
    assert.equal(scrub.scrubBreadcrumb({ category, message: 'x' }), null, category);
  }
  const nav = scrub.scrubBreadcrumb({ category: 'navigation', message: `to /edit-item/${ITEM_ID}`,
    data: { from: '/', to: `/edit-item/${ITEM_ID}?name=Oat`, params: { id: ITEM_ID, name: 'Oat milk' } } });
  assert.deepEqual(nav.data, { from: '/', to: '/edit-item/:id' }, 'route params (item names) are dropped');
  assert.equal(nav.message, 'to /edit-item/:id');
  assert.deepEqual(scrub.scrubBreadcrumb({ category: 'app.lifecycle', message: 'foreground' }),
    { category: 'app.lifecycle', message: 'foreground' });
});

// KAN-347: a URL query carries an address percent-encoded.
test('breadcrumbs: a path in the message loses its query and fragment, so an encoded address is not kept (KAN-347)', () => {
  const message = text => scrub.scrubBreadcrumb({ category: 'navigation', message: text }).message;
  const out = message('to /confirm-email?email=a%40example.com');
  assert.equal(out, 'to /confirm-email');
  assert.doesNotMatch(out, /example|a%40/i);
  assert.equal(message('/confirm-email#email=a%40example.com'), '/confirm-email');
  assert.equal(message('from /a?x=1 to /b?email=a%40example.com'), 'from /a to /b');
  assert.equal(message('/pantry'), '/pantry');
  assert.equal(message(`/edit-item/${ITEM_ID}`), '/edit-item/:id');
  assert.equal(message('foreground?'), 'foreground?');
  // Final reviews: a quote inside the query, a path after a quote or a bracket.
  assert.equal(message("to /add?item=Ben's%20milk"), 'to /add');
  assert.equal(message('to "/x?item=milk"'), 'to "/x');
  assert.equal(message('(/x?item=milk)'), '(/x');
});

test('text: percent-encoded e-mail addresses are masked, also double-encoded and inside a query (KAN-347)', () => {
  assert.equal(scrub.scrubText('resend failed for a%40example.com'), 'resend failed for [email]');
  assert.equal(scrub.scrubText('resend failed for A%2540EXAMPLE.COM'), 'resend failed for [email]');
  assert.equal(scrub.scrubText('resend failed for a%252540example.com'), 'resend failed for [email]');
  assert.equal(scrub.scrubText('GET https://x.supabase.co/auth?email=a%40example.com failed'), 'GET https://x.supabase.co/auth failed');
  assert.equal(scrub.scrubText('open confirm-email?email=pf.test.alice%40example.com&x=1'), 'open confirm-email?email=[email]&x=1');
  for (const kept of ['Oat%20milk', '100%20off', '50% off', '50% of users', 'what? no']) assert.equal(scrub.scrubText(kept), kept);
});

test('events: no user, request body, cookies, headers, query, extra data or unknown contexts; texts scrubbed', () => {
  const event = {
    message: 'failed for pf.test.alice@example.com',
    user: { id: 'u1', email: 'pf.test.alice@example.com', ip_address: '{{auto}}' },
    request: { url: 'https://x.supabase.co/rest/v1/pantry_items?name=eq.Oat', data: { name: 'Oat milk' },
      cookies: { a: 'b' }, headers: { Authorization: `Bearer ${JWT}` }, query_string: 'name=eq.Oat' },
    exception: { values: [{ type: 'Error', value: `duplicate: Key (household_id, lower(name))=(1, oat milk) already exists. ${JWT}` }] },
    extra: { details: 'Key (name)=(oat milk)', hint: 'x' },
    contexts: { app: { app_version: '0.1.0' }, device: { model: 'POCO X6' }, os: { name: 'Android' },
      runtime: { name: 'Hermes' }, Error: { details: 'oat milk' }, state: { form: 'Oat milk' } },
    breadcrumbs: [{ category: 'console', message: 'Oat milk' }, { category: 'navigation', data: { to: '/' } }],
    server_name: 'my-phone',
    tags: { environment: 'production-beta' },
  };
  const out = scrub.scrubEvent(event);
  assert.equal(out.user, undefined);
  assert.deepEqual(out.request, { url: 'https://x.supabase.co/rest/v1/pantry_items' });
  assert.equal(out.message, 'failed for [email]');
  assert.equal(out.exception.values[0].value, 'duplicate: Key ([redacted]) already exists. [jwt]');
  assert.equal(out.extra, undefined);
  assert.deepEqual(Object.keys(out.contexts).sort(), ['app', 'device', 'os', 'runtime']);
  assert.deepEqual(out.breadcrumbs, [{ category: 'navigation', data: { to: '/' } }]);
  assert.equal(out.server_name, undefined);
  assert.deepEqual(out.tags, { environment: 'production-beta' });
});

// KAN-285 (TEST-12): the shapes the event test above does not send. The coverage report (KAN-283) showed these branches unexecuted.
test('events: an object-shaped message has its message and formatted texts scrubbed and keeps its shape', () => {
  const out = scrub.scrubEvent({
    message: { message: 'sign-in failed for pf.test.alice@example.com', formatted: `session ${JWT} rejected: password=Fake-Pass 1` },
  });
  assert.deepEqual(out.message, { message: 'sign-in failed for [email]', formatted: 'session [jwt] rejected: password=[redacted]' });

  const nonText = scrub.scrubEvent({ message: { message: 'Key (name)=(oat milk) already exists.', formatted: 42 } });
  assert.deepEqual(nonText.message, { message: 'Key ([redacted]) already exists.', formatted: 42 }, 'a non-text formatted is left as it is');

  const input = { message: { formatted: 'failed for pf.test.alice@example.com' } };
  scrub.scrubEvent(input);
  assert.deepEqual(input.message, { formatted: 'failed for pf.test.alice@example.com' }, 'the caller\'s object is not changed');

  const withParams = scrub.scrubEvent({
    message: { message: 'sign-in failed for %s', params: ['pf.test.alice@example.com', { name: 'Oat milk' }] },
  });
  assert.deepEqual(withParams.message, { message: 'sign-in failed for %s' }, 'params are dropped');
});

test('events: a logentry has its message and formatted texts scrubbed and its params dropped; other fields and the caller\'s object are unchanged', () => {
  const input = {
    logentry: {
      message: 'sign-in failed for pf.test.alice@example.com: %s',
      params: ['pf.test.alice@example.com', { name: 'Oat milk' }],
      formatted: `session ${JWT} rejected: password=Fake-Pass 1`,
    },
    level: 'error',
    tags: { environment: 'production-beta' },
  };
  const before = structuredClone(input);
  const out = scrub.scrubEvent(input);
  assert.deepEqual(out.logentry, { message: 'sign-in failed for [email]: %s', formatted: 'session [jwt] rejected: password=[redacted]' });
  assert.equal(out.level, 'error');
  assert.deepEqual(out.tags, { environment: 'production-beta' });
  assert.deepEqual(input, before, 'the caller\'s object is not changed');

  const nonText = scrub.scrubEvent({ logentry: { message: 'Key (name)=(oat milk) already exists.', formatted: 42 } });
  assert.deepEqual(nonText.logentry, { message: 'Key ([redacted]) already exists.', formatted: 42 }, 'a non-text formatted is left as it is');
});

test('events: a parameterize message is scrubbed in the exception value as well as in logentry', () => {
  const { parameterize } = require('@sentry/core');
  const message = parameterize`sign-in failed for ${'pf.test.alice@example.com'}`;
  const frames = [{ filename: 'app:///index.bundle', lineno: 1 }];
  const out = scrub.scrubEvent({
    level: 'info',
    exception: { values: [{ value: message, stacktrace: { frames } }] },
    logentry: { message: message.__sentry_template_string__, params: message.__sentry_template_values__ },
  });
  assert.equal(out.exception.values[0].value, 'sign-in failed for [email]');
  assert.equal(typeof out.exception.values[0].value, 'string');
  assert.deepEqual(out.logentry, { message: 'sign-in failed for %s' });
  assert.deepEqual(out.exception.values[0].stacktrace, { frames });
});

test('events: an exception-only crash gets no message; a request without a URL keeps nothing; a non-text exception value is kept', () => {
  const frames = [{ filename: 'app:///index.bundle', lineno: 1 }];
  const out = scrub.scrubEvent({
    request: { data: { name: 'Oat milk' }, headers: { Authorization: `Bearer ${JWT}` }, cookies: { a: 'b' } },
    exception: { values: [{ type: 'Error', stacktrace: { frames } }, { type: 'Error', value: 42 },
      { type: 'Error', value: 'failed for pf.test.alice@example.com' }] },
  });
  assert.equal('message' in out, false, 'no message key is added');
  assert.equal('logentry' in out, false, 'no logentry key is added');
  assert.deepEqual(out.request, {}, 'body, headers and cookies are dropped even without a URL');
  assert.deepEqual(out.exception.values, [{ type: 'Error', stacktrace: { frames } }, { type: 'Error', value: 42 },
    { type: 'Error', value: 'failed for [email]' }]);
});

test('breadcrumbs: a breadcrumb without a text category is dropped', () => {
  for (const category of [undefined, null, 42, ['navigation'], { toString: () => 'navigation' }]) {
    assert.equal(scrub.scrubBreadcrumb({ category, message: 'Oat milk' }), null, String(category));
  }
  assert.equal(scrub.scrubBreadcrumb({ message: 'Oat milk' }), null, 'no category at all');
});

test('init options: off without a DSN; errors only with one', () => {
  assert.equal(reporting.crashReportingOptions({}), null);
  assert.equal(reporting.crashReportingOptions({ EXPO_PUBLIC_SENTRY_DSN: '' }), null);
  const options = reporting.crashReportingOptions({ EXPO_PUBLIC_SENTRY_DSN: DSN });
  assert.equal(options.dsn, DSN);
  assert.equal(options.environment, 'production-beta');
  assert.equal(options.sendDefaultPii, false);
  assert.equal(options.enableAutoSessionTracking, false);
  assert.equal(options.attachScreenshot, false);
  assert.equal(options.attachViewHierarchy, false);
  assert.equal(options.enableCaptureFailedRequests, false);
  assert.equal(options.enableLogs, false);
  for (const off of ['enableAppStartTracking', 'enableNativeFramesTracking', 'enableStallTracking', 'enableUserInteractionTracing']) {
    assert.equal(options[off], false, off);
  }
  assert.equal(options.tracesSampleRate, undefined, 'no tracing');
  assert.equal(options.profilesSampleRate, undefined, 'no profiling');
  assert.equal(options.replaysSessionSampleRate, undefined, 'no replay');
  assert.equal(options.replaysOnErrorSampleRate, undefined, 'no replay on error');
  assert.equal(options.beforeSend, scrub.scrubEvent);
  assert.equal(options.beforeBreadcrumb, scrub.scrubBreadcrumb);
  const kept = options.integrations([{ name: 'ReactNativeErrorHandlers' }, { name: 'ReactNativeTracing' }, { name: 'MobileReplay' },
    { name: 'Feedback' }, { name: 'HttpClient' }, { name: 'Screenshot' }, { name: 'ViewHierarchy' }, { name: 'NativeFrames' },
    { name: 'StallTracking' }, { name: 'AppStart' }, { name: 'ReactNavigation' }, { name: 'Breadcrumbs' }]);
  assert.deepEqual(kept.map(i => i.name), ['ReactNativeErrorHandlers', 'Breadcrumbs']);
  assert.equal(reporting.crashReportingOptions({ EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: 'verification' }).environment, 'verification');
  assert.equal(reporting.crashReportingOptions({ EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: 'anything' }).environment, 'production-beta');
});

test('initCrashReporting calls the SDK only when a DSN is configured', () => {
  const calls = [];
  const sdk = { init: options => calls.push(options) };
  assert.equal(reporting.initCrashReporting(sdk, {}), false);
  assert.equal(calls.length, 0);
  assert.equal(reporting.initCrashReporting(sdk, { EXPO_PUBLIC_SENTRY_DSN: DSN }), true);
  assert.equal(calls.length, 1);
});

// KAN-341: a render error caught by the error screen. Each test loads its own module, so "initialized" and "already reported" start empty.
const freshReporting = () => load('lib/crash-reporting.ts', { './crash-scrub': scrub });
const captures = () => { const calls = []; return { calls, captureException: (...args) => calls.push(args) }; };

test('render errors: nothing is sent without a DSN (KAN-341)', () => {
  const fresh = freshReporting();
  const sdk = captures();
  fresh.reportRenderError(sdk, new Error('before init'), '\n    at Screen');
  assert.equal(fresh.initCrashReporting({ init() {} }, {}), false);
  fresh.reportRenderError(sdk, new Error('no dsn'), '\n    at Screen');
  assert.equal(sdk.calls.length, 0);
});

test('render errors: reported once per error as fatal and unhandled; a broken SDK does not throw (KAN-341)', () => {
  const fresh = freshReporting();
  fresh.initCrashReporting({ init() {} }, { EXPO_PUBLIC_SENTRY_DSN: DSN });
  const sdk = captures();
  const error = new Error('render failed');
  fresh.reportRenderError(sdk, error, '\n    at Screen');
  // The same failure after Try again: the same throw site, other frames below it.
  const again = new Error('render failed');
  again.stack = `${error.stack}\n    at anotherRenderPath (app:///index.bundle:1:1)`;
  fresh.reportRenderError(sdk, again, '\n    at Screen');
  assert.equal(sdk.calls.length, 1);
  assert.equal(sdk.calls[0][0], error);
  assert.deepEqual(sdk.calls[0][1], {
    captureContext: { level: 'fatal', contexts: { react: { componentStack: '\n    at Screen' } } },
    mechanism: { type: 'react.errorboundary', handled: false },
  });
  fresh.reportRenderError(sdk, new Error('another failure'), undefined);
  fresh.reportRenderError(sdk, 'a thrown string', null);
  fresh.reportRenderError(sdk, 'a thrown string', null);
  assert.equal(sdk.calls.length, 3);
  assert.doesNotThrow(() => fresh.reportRenderError({ captureException() { throw new Error('sdk broke'); } }, new Error('third'), ''));
});

// The real Sentry pipeline with a stand-in transport and the app's beforeSend; returns the events as sent.
async function sentThroughPipeline(report) {
  const core = require('@sentry/core');
  const fresh = freshReporting();
  const sent = [];
  const client = new core.ServerRuntimeClient({
    dsn: DSN, integrations: [], beforeSend: scrub.scrubEvent,
    stackParser: core.createStackParser(),
    transport: () => ({ send: async envelope => { sent.push(...envelope[1].filter(([head]) => head.type === 'event').map(([, body]) => body)); return {}; }, flush: async () => true }),
  });
  core.setCurrentClient(client);
  client.init();
  try {
    fresh.initCrashReporting({ init() {} }, { EXPO_PUBLIC_SENTRY_DSN: DSN });
    report(fresh, core);
    await client.flush(2000);
    return sent;
  } finally {
    await client.close(2000);
    core.setCurrentClient(undefined);
  }
}

// The real Sentry pipeline with a stand-in transport: the level and mechanism in the hint must reach the event, after beforeSend.
test('render errors: the sent event is fatal and unhandled and passes the scrubbing, which drops the component stack (KAN-341)', async () => {
  const sent = await sentThroughPipeline((fresh, core) =>
    fresh.reportRenderError(core, new Error('failed for pf.test.alice@example.com'), '\n    at Row (pf.test.alice@example.com)'));
  assert.equal(sent.length, 1);
  const [event] = sent;
  assert.equal(event.level, 'fatal');
  assert.deepEqual(event.exception.values[0].mechanism, { type: 'react.errorboundary', handled: false });
  assert.equal(event.exception.values[0].value, 'failed for [email]');
  assert.equal(event.contexts?.react, undefined);
  assert.doesNotMatch(JSON.stringify(event), /alice|at Row/);
});

// KAN-345: failures the app handles itself (the stored language could not be read or written).
test('handled errors: nothing is sent without a DSN (KAN-345)', () => {
  const fresh = freshReporting();
  const sdk = captures();
  fresh.reportHandledError(sdk, 'language-read', new Error('before init'));
  assert.equal(fresh.initCrashReporting({ init() {} }, {}), false);
  fresh.reportHandledError(sdk, 'language-read', new Error('no dsn'));
  assert.equal(sdk.calls.length, 0);
});

test('handled errors: once per call site and error name, as a handled warning; a broken SDK does not throw (KAN-345)', () => {
  const fresh = freshReporting();
  fresh.initCrashReporting({ init() {} }, { EXPO_PUBLIC_SENTRY_DSN: DSN });
  const sdk = captures();
  const error = new Error('storage failed');
  fresh.reportHandledError(sdk, 'language-read', error);
  fresh.reportHandledError(sdk, 'language-read', new Error('another message, same site and name'));
  assert.equal(sdk.calls.length, 1);
  assert.equal(sdk.calls[0][0], error);
  assert.deepEqual(sdk.calls[0][1], {
    captureContext: { level: 'warning', tags: { handled_site: 'language-read' } },
    mechanism: { type: 'generic', handled: true },
  });
  fresh.reportHandledError(sdk, 'language-write', error);
  fresh.reportHandledError(sdk, 'language-read', new TypeError('storage failed'));
  fresh.reportHandledError(sdk, 'language-read', 'a thrown string');
  fresh.reportHandledError(sdk, 'language-read', 'a thrown string');
  assert.equal(sdk.calls.length, 4);
  const broken = { captureException() { throw new Error('sdk broke'); } };
  assert.doesNotThrow(() => fresh.reportHandledError(broken, 'language-write', new RangeError('third')));
});

test('handled errors: the sent event is a handled warning and passes the scrubbing (KAN-345)', async () => {
  const sent = await sentThroughPipeline((fresh, core) =>
    fresh.reportHandledError(core, 'language-write', new Error('failed for pf.test.alice@example.com')));
  assert.equal(sent.length, 1);
  const [event] = sent;
  assert.equal(event.level, 'warning');
  assert.deepEqual(event.exception.values[0].mechanism, { type: 'generic', handled: true });
  assert.equal(event.tags.handled_site, 'language-write');
  assert.equal(event.exception.values[0].value, 'failed for [email]');
  assert.doesNotMatch(JSON.stringify(event), /alice/);
});

test('the verification trigger exists only with the build flag, and fires only for its own links', async () => {
  const listeners = [];
  const linking = { addEventListener: (type, cb) => { listeners.push(cb); return { remove() {} }; }, getInitialURL: async () => null };
  const crashes = [];
  const sdk = { nativeCrash: () => crashes.push('native') };
  const thrown = [];
  const schedule = fn => { try { fn(); } catch (error) { thrown.push(error); } };
  assert.equal(verification.registerCrashVerification({}, { Linking: linking, Sentry: sdk, schedule }), false);
  assert.equal(verification.registerCrashVerification({ EXPO_PUBLIC_SENTRY_VERIFICATION: 'true' }, { Linking: linking, Sentry: sdk, schedule }), false);
  assert.equal(listeners.length, 0, 'without the flag nothing is registered');
  assert.equal(verification.registerCrashVerification({ EXPO_PUBLIC_SENTRY_VERIFICATION: '1' }, { Linking: linking, Sentry: sdk, schedule }), true);
  assert.equal(listeners.length, 1);
  listeners[0]({ url: 'pantryflowtest://edit-item/1' });
  assert.equal(thrown.length + crashes.length, 0, 'other links do nothing');
  listeners[0]({ url: 'pantryflowtest://sentry-verify/js' });
  assert.equal(thrown.length, 1);
  assert.match(thrown[0].message, /^PantryFlow Sentry verification \d+$/);
  listeners[0]({ url: 'pantryflowtest://sentry-verify/native' });
  assert.deepEqual(crashes, ['native']);
});

test('the root layout reads the Sentry values with literal process.env accesses, so Expo inlines them', () => {
  const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
  for (const name of ['EXPO_PUBLIC_SENTRY_DSN', 'EXPO_PUBLIC_SENTRY_ENVIRONMENT', 'EXPO_PUBLIC_SENTRY_VERIFICATION']) {
    assert.match(layout, new RegExp(`process\\.env\\.${name}\\b`), name);
  }
  assert.match(layout, /initCrashReporting\(/);
  assert.match(layout, /registerCrashVerification\(/);
});

const TOKEN = 'sntrys_eyJpYXQiOjF9_notarealsecret';

test('build values: test builds report and upload nothing; verification and release builds upload with the token', () => {
  const plain = buildEnv.e2eSentryEnv({ verification: false, dsn: DSN, token: TOKEN });
  assert.deepEqual(plain, { EXPO_PUBLIC_SENTRY_DSN: '', EXPO_PUBLIC_SENTRY_ENVIRONMENT: '', EXPO_PUBLIC_SENTRY_VERIFICATION: '', SENTRY_AUTH_TOKEN: '', SENTRY_DISABLE_AUTO_UPLOAD: 'true' },
    'a test build never gets the token, even if one is passed');
  const verify = buildEnv.e2eSentryEnv({ verification: true, dsn: DSN, token: TOKEN });
  assert.deepEqual(verify, { EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: 'verification', EXPO_PUBLIC_SENTRY_VERIFICATION: '1', SENTRY_AUTH_TOKEN: TOKEN, SENTRY_DISABLE_AUTO_UPLOAD: 'false' });
  assert.throws(() => buildEnv.e2eSentryEnv({ verification: true, dsn: '', token: TOKEN }), /DSN/);
  assert.throws(() => buildEnv.e2eSentryEnv({ verification: true, dsn: DSN, token: '' }), /token/);
  assert.deepEqual(buildEnv.releaseSentryEnv(DSN, TOKEN), { EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: '', EXPO_PUBLIC_SENTRY_VERIFICATION: '', SENTRY_AUTH_TOKEN: TOKEN, SENTRY_DISABLE_AUTO_UPLOAD: 'false' });
  assert.throws(() => buildEnv.releaseSentryEnv(DSN, ''), /token/);
  assert.throws(() => buildEnv.releaseSentryEnv(DSN, 'sntryu_personal'), /organization token/, 'only an organization token (fixed upload scope)');
  assert.equal(buildEnv.SENTRY_TOKEN_CREDENTIAL, 'OWN/PANTRYFLOW_SENTRY_AUTH_TOKEN');
});

test('uploads: the token is read from Credential Manager in the release and verification builds only', () => {
  const release = fs.readFileSync(path.join(root, 'scripts/build-release.cjs'), 'utf8');
  assert.match(release, /readWindowsCredential\(SENTRY_TOKEN_CREDENTIAL\)/);
  assert.match(release, /readWindowsCredential\(UPLOAD_CREDENTIAL\)/, 'the upload-key password uses the same reader');
  const e2e = fs.readFileSync(path.join(root, 'scripts/build-e2e.cjs'), 'utf8');
  assert.match(e2e, /verification \? readWindowsCredential\(SENTRY_TOKEN_CREDENTIAL\)/, 'only the verification build reads the token');
});

test('source maps: metro uses the Sentry serializer, and both build workspaces copy metro.config.js', () => {
  const metro = fs.readFileSync(path.join(root, 'metro.config.js'), 'utf8');
  assert.match(metro, /getSentryExpoConfig\(__dirname\)/);
  const { APP_FILES } = require('../scripts/release-config.cjs');
  assert.ok(APP_FILES.includes('metro.config.js'));
  const e2e = fs.readFileSync(path.join(root, 'scripts/build-e2e.cjs'), 'utf8');
  assert.match(e2e, /for \(const name of APP_FILES\)/);
});

test('the bundle check finds a complete EU DSN for the project, not a loose host name', () => {
  assert.equal(buildEnv.bundleHasSentryDsn(`var a="${DSN}";`), true);
  assert.equal(buildEnv.bundleHasSentryDsn('see https://docs.example/ingest.de.sentry.io/ for hosts'), false, 'a host name alone is not a DSN');
  assert.equal(buildEnv.bundleHasSentryDsn(DSN.replace('.de.sentry.io', '.us.sentry.io')), false, 'not the EU ingest');
  assert.equal(buildEnv.bundleHasSentryDsn(DSN.replace('/4512512546177104', '/1')), false, 'another project');
  assert.equal(buildEnv.bundleHasSentryDsn(Buffer.from(`x${DSN}x`)), true, 'accepts the bundle bytes');
  // Hermes stores its strings back to back, so the next string can start with a digit right after the DSN.
  assert.equal(buildEnv.bundleHasSentryDsn(Buffer.from(`g${DSN}0123abc`)), true, 'a DSN followed directly by the next Hermes string');
  const e2e = fs.readFileSync(path.join(root, 'scripts/build-e2e.cjs'), 'utf8');
  assert.match(e2e, /bundleHasSentryDsn\(/, 'the e2e build uses it');
});

test('the DSN check accepts only the EU ingest of project pantryflow', () => {
  assert.deepEqual(buildEnv.sentryDsnProblems(DSN), []);
  assert.ok(buildEnv.sentryDsnProblems('').some(p => /missing/.test(p)));
  assert.ok(buildEnv.sentryDsnProblems(DSN.replace('.de.sentry.io', '.us.sentry.io')).some(p => /EU/.test(p)));
  assert.ok(buildEnv.sentryDsnProblems(DSN.replace('/4512512546177104', '/1')).some(p => /project/.test(p)));
  assert.ok(buildEnv.sentryDsnProblems('http://k@o1.ingest.de.sentry.io/4512512546177104').some(p => /https/.test(p)));
});

test('build scripts use these values: the e2e build always, the release build with the DSN check', () => {
  const e2e = fs.readFileSync(path.join(root, 'scripts/build-e2e.cjs'), 'utf8');
  assert.match(e2e, /e2eSentryEnv\(/);
  const release = fs.readFileSync(path.join(root, 'scripts/build-release.cjs'), 'utf8');
  assert.match(release, /releaseSentryEnv\(/);
  assert.match(release, /sentryDsnProblems\(/);
});

test('app.json: the Sentry Expo plugin for organization mw-software-solutions and project pantryflow', () => {
  const plugins = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo.plugins;
  const entry = plugins.find(p => Array.isArray(p) && p[0] === '@sentry/react-native/expo');
  assert.ok(entry, 'plugin configured');
  assert.equal(entry[1].organization, 'mw-software-solutions');
  assert.equal(entry[1].project, 'pantryflow');
  assert.equal(JSON.stringify(entry).includes('authToken'), false, 'no auth token in app.json');
  // The R8 mapping through Sentry's Android Gradle plugin; no source code uploaded, no tracing instrumentation.
  assert.deepEqual(entry[1].experimental_android, { enableAndroidGradlePlugin: true, includeSourceContext: false, includeNativeSources: false });
});

// Final review C5 (R14, Review Focus 6): the password-recovery link, a token and the typed password must not survive the scrubber,
// whether they arrive in a navigation breadcrumb or inside an error. Fixed fake values only.
test('R14: a reset-link code, a JWT-shaped token and the password do not survive scrubBreadcrumb or scrubEvent', () => {
  const CODE = 'fake-recovery-code-0123456789';
  const PASSWORD = 'Fake-Password-For-Tests-1!';
  const link = `pantryflowtest://auth/reset?code=${CODE}`;
  const fragmentLink = `pantryflowtest://auth/callback#access_token=${JWT}&refresh_token=fake-refresh-token&type=recovery`;
  const breadcrumbs = [
    scrub.scrubBreadcrumb({ category: 'navigation', message: `Navigation to ${link}`, data: { from: '/', to: link, params: { code: CODE } } }),
    scrub.scrubBreadcrumb({ category: 'navigation', message: `Opened ${fragmentLink}`, data: { to: fragmentLink } }),
  ];
  const event = scrub.scrubEvent({
    message: `Link ${link} failed with token ${JWT}`,
    request: { url: link, data: { password: PASSWORD } },
    extra: { password: PASSWORD, code: CODE },
    exception: { values: [
      { type: 'Error', value: `exchange of ${link} failed; session ${JWT}; body {"password":"${PASSWORD}"}` },
      { type: 'Error', value: `update rejected: password=${PASSWORD}&code=${CODE}` },
    ] },
    breadcrumbs: [{ category: 'navigation', message: `Navigation to ${link}`, data: { to: link } }],
  });
  const text = JSON.stringify([breadcrumbs, event]);
  for (const [name, secret] of [['code', CODE], ['token', JWT], ['refresh token', 'fake-refresh-token'], ['password', PASSWORD]]) {
    assert.ok(!text.includes(secret), `the ${name} survived the scrubber`);
  }
  assert.equal(breadcrumbs[0].data.to, 'pantryflowtest://auth/reset', 'the route itself is still useful');
});

// Test-quality review TQ-2 (2026-12-04): checking only that a whole secret is gone lets a scrubber that leaves most of it through
// pass. These cases pin the exact output, so any surviving part of a value fails. String.raw keeps the backslashes of escaped values.
test('TQ-2: secret fields are removed whole, escaped and multiword values included; the exact output is pinned', () => {
  const cases = [
    ['update rejected: password=correct horse battery staple', 'update rejected: password=[redacted]'],
    ['body {"password":"Fake-Pass 1"}', 'body {"password":[redacted]}'],
    [String.raw`body {"password":"a\"b c d"}`, 'body {"password":[redacted]}'],
    [String.raw`obj { password: 'it\'s a secret' }`, 'obj { password: [redacted] }'],
    [String.raw`body: "{\"current_password\":\"x y z\",\"other\":1}"`, String.raw`body: "{\"current_password\":[redacted],\"other\":1}"`],
    ['body {"new_password":"x y z","passphrase":"p q"}', 'body {"new_password":[redacted],"passphrase":[redacted]}'],
    ['body {"code":"0b9f2c1e-7a54-4c3d-9e21-5f6a7b8c9d0e"}', 'body {"code":"[redacted]"}'],
    [String.raw`body {"code":"ab\"cd-0b9f2c1e"}`, 'body {"code":"[redacted]"}'],
    [String.raw`body: "{\"code\":\"0b9f2c1e-7a54-4c3d-9e21-5f6a7b8c9d0e\"}"`, String.raw`body: "{\"code\":\"[redacted]\"}"`],
    ["obj { code: 'fake-recovery-code-0123456789' }", "obj { code: '[redacted]' }"],
    ['exchange code=abc&x=1', 'exchange code=[redacted]&x=1'],
    ['retry {"refresh_token":"rt-1","token_hash":"th-2"} access_token=at-3', 'retry {"refresh_token":[redacted],"token_hash":[redacted]} access_token=[redacted]'],
    // Error codes stay readable: they are what a report is for.
    ['{"code":"flow_state_expired"}', '{"code":"flow_state_expired"}'],
    [String.raw`body: "{\"code\":\"23505\"}"`, String.raw`body: "{\"code\":\"23505\"}"`],
    ['error_code=otp_expired', 'error_code=otp_expired'],
    ['{"code":"PGRST116"} {"code":"42P01"}', '{"code":"PGRST116"} {"code":"42P01"}'],
    // Branch review S2: suffixed password names and auth-js's PKCE exchange body.
    ['password_confirmation=hunter2 hunter3', 'password_confirmation=[redacted]'],
    ['form { passwordConfirm: "x y" }', 'form { passwordConfirm: [redacted] }'],
    ['body {"auth_code":"0b9f2c1e-7a54-4c3d-9e21-5f6a7b8c9d0e","code_verifier":"v-1"}', 'body {"auth_code":[redacted],"code_verifier":[redacted]}'],
    // Re-review: an escaped quote inside JSON escaped in a string, a backslash in an unquoted value, a value cut before its quote closes.
    [String.raw`body: "{\"password\":\"a\\\" b c\"}"`, String.raw`body: "{\"password\":[redacted]}"`],
    [String.raw`password: a\b c`, 'password: [redacted]'],
    ['{"password":"abc', '{"password":[redacted]'],
    [String.raw`{"password":"a\"b`, '{"password":[redacted]'],
    ['{"code":"123456"}', '{"code":"[redacted]"}'],
    // Second re-review: a backslash before a quote in an unquoted value.
    [String.raw`password: abc\"def ghi`, 'password: [redacted]'],
    [String.raw`password: it\'s secret`, 'password: [redacted]'],
    [String.raw`password=ab\\"cd ef&next=1`, 'password=[redacted]&next=1'],
    ['{"password":"a","user":"b"}', '{"password":[redacted],"user":"b"}'],
  ];
  for (const [input, expected] of cases) assert.equal(scrub.scrubText(input), expected);
});

// Branch review S2: the e-mail pattern was quadratic on a long run of letters (about 10 s at 100 KB) and an error message can be long.
// The re-review found the same shape in the URL scheme (`a.a.a.`) and in the field names (`passwordpassword...`).
// Text over 8 KB is cut before any pattern runs, which bounds the slow shapes the second re-review found (`a://`, nested `Key (`).
test('the scrubber stays fast on 100 KB runs of letters, dotted letters, URL schemes, nested keys and repeated field names', () => {
  for (const text of ['a'.repeat(100000), 'a.'.repeat(50000), 'password'.repeat(12500), 'secret_'.repeat(14000),
    'a://'.repeat(25000), 'http://a'.repeat(12500), `Key (${'('.repeat(50000)})=(`, 'a%40'.repeat(25000), '%25'.repeat(33000)]) {
    const started = Date.now();
    scrub.scrubText(`${text} done`);
    assert.ok(Date.now() - started < 1000, `scrubText took more than 1 s on 100 KB of ${JSON.stringify(text.slice(0, 16))}`);
  }
  // KAN-347: the path rule of breadcrumb messages.
  for (const text of [' /'.repeat(50000), '(/'.repeat(50000), '/a?'.repeat(33000), '%40a'.repeat(25000)]) {
    const started = Date.now();
    scrub.scrubBreadcrumb({ category: 'navigation', message: `${text} done` });
    assert.ok(Date.now() - started < 1000, `scrubBreadcrumb took more than 1 s on 100 KB of ${JSON.stringify(text.slice(0, 16))}`);
  }
  const long = scrub.scrubText(`${'x'.repeat(10000)} password=secret`);
  assert.equal(long.length, 8192 + ' [truncated]'.length);
  assert.ok(!long.includes('secret'), 'text past the cut is not reported at all');
});

// Red-team RT-4 (2026-12-04): JSON-formatted codes and multiword passphrases must not survive either. A PKCE auth code is a UUID;
// error codes (snake_case words, short numbers) stay readable, because they are what a crash report is for. Fixed fake values only.
test('RT-4: a JSON or object-style code and a multiword passphrase do not survive; error codes stay readable', () => {
  const AUTH_CODE = '0b9f2c1e-7a54-4c3d-9e21-5f6a7b8c9d0e';
  const PHRASE = 'synthetic horse battery staple';
  const SECRET = 'opaqueSyntheticValue4711';
  const texts = [
    `exchange failed: {"code":"${AUTH_CODE}","code_verifier":"x"}`,
    `exchange failed: { code: '${AUTH_CODE}' }`,
    `update rejected: password=${PHRASE}`,
    `update rejected: current_password=${PHRASE}&x=1`,
    `form state: password: ${PHRASE}`,
    `reset form: new_password=${PHRASE}; passphrase: ${PHRASE}`,
    `retry body: {"refresh_token":"${SECRET}","token_hash":"${SECRET}"} access_token=${SECRET}`,
  ];
  const event = scrub.scrubEvent({ message: texts.join(' | '), exception: { values: texts.map(value => ({ type: 'Error', value })) } });
  const out = JSON.stringify(event);
  assert.ok(!out.includes(AUTH_CODE), 'the auth code survived');
  assert.ok(!out.includes(SECRET), 'a token-named value survived');
  for (const word of ['horse', 'battery', 'staple']) assert.ok(!out.includes(word), `part of the passphrase survived: ${word}`);
  assert.equal(scrub.scrubText('{"code":"flow_state_expired","msg":"x"}'), '{"code":"flow_state_expired","msg":"x"}');
  assert.equal(scrub.scrubText('{"code":"23505"}'), '{"code":"23505"}');
  assert.equal(scrub.scrubText('error_code=otp_expired'), 'error_code=otp_expired');
});

// KAN-97 F2: registration passes the address to confirm-email as a route param; a navigation breadcrumb for that route
// keeps from/to as paths only and drops other data. The message text is not covered: scrubText does not mask a
// percent-encoded address (a%40example.com); no code emits such a breadcrumb today (ReactNavigation excluded, no addBreadcrumb).
test('breadcrumbs: a navigation to confirm-email with an email param keeps from/to as paths and drops the params', () => {
  const nav = scrub.scrubBreadcrumb({ category: 'navigation', message: 'to /confirm-email?email=a%40example.com',
    data: { from: '/register', to: '/confirm-email?email=a%40example.com', params: { email: 'a@example.com' } } });
  assert.deepEqual(nav.data, { from: '/register', to: '/confirm-email' });
  assert.doesNotMatch(JSON.stringify(nav.data), /example\.com|a%40/);
});

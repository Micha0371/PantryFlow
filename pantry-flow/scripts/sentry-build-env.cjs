'use strict';
// KAN-104: which Sentry values each build gets (owner decisions 2026-11-29).
// - e2e test builds (com.pantryflow.test): no DSN, so they report nothing; the DSN is set to '' so a
//   value from the shell cannot leak in.
// - the verification build (an e2e build with PANTRY_SENTRY_VERIFICATION=1): the DSN, environment
//   "verification" and the forced-crash trigger.
// - the release build: the DSN from .env, checked against the EU ingest of project pantryflow.
// Uploads (JS source maps, R8 mapping): only the verification and release builds, with the organization
// token from Credential Manager (owner, 2026-11-29); test builds never get the token.

const SENTRY_PROJECT_ID = '4512512546177104';
const SENTRY_TOKEN_CREDENTIAL = 'OWN/PANTRYFLOW_SENTRY_AUTH_TOKEN';
const EU_INGEST = /^o\d+\.ingest\.de\.sentry\.io$/;

function sentryDsnProblems(dsn) {
  if (!dsn) return ['EXPO_PUBLIC_SENTRY_DSN is missing'];
  let url;
  try { url = new URL(dsn); } catch { return ['EXPO_PUBLIC_SENTRY_DSN is not a URL']; }
  const problems = [];
  if (url.protocol !== 'https:') problems.push('EXPO_PUBLIC_SENTRY_DSN must use https');
  if (!EU_INGEST.test(url.hostname)) problems.push('EXPO_PUBLIC_SENTRY_DSN must point to the EU ingest (*.ingest.de.sentry.io)');
  if (url.pathname !== `/${SENTRY_PROJECT_ID}`) problems.push(`EXPO_PUBLIC_SENTRY_DSN must be for project pantryflow (${SENTRY_PROJECT_ID})`);
  if (!url.username) problems.push('EXPO_PUBLIC_SENTRY_DSN has no public key');
  return problems;
}

// The complete DSN of this project on the EU ingest, as Expo inlines it into the bundle: public key,
// organization ingest host and project id. A host name alone does not count. No boundary after the
// project id: Hermes stores strings back to back, so the next string may start with a digit.
const BUNDLED_DSN = new RegExp(`https://[0-9a-f]{32}@o\\d+\\.ingest\\.de\\.sentry\\.io/${SENTRY_PROJECT_ID}`);

function bundleHasSentryDsn(bundle) {
  return BUNDLED_DSN.test(Buffer.isBuffer(bundle) ? bundle.toString('latin1') : String(bundle));
}

// An organization token (sntrys_) has a fixed scope: upload source maps and create releases only.
function uploadToken(token) {
  if (!token) throw new Error('the Sentry upload token is missing');
  if (!token.startsWith('sntrys_')) throw new Error('the Sentry upload token must be an organization token (sntrys_)');
  return token;
}

function e2eSentryEnv({ verification, dsn, token }) {
  if (!verification) {
    return { EXPO_PUBLIC_SENTRY_DSN: '', EXPO_PUBLIC_SENTRY_ENVIRONMENT: '', EXPO_PUBLIC_SENTRY_VERIFICATION: '', SENTRY_AUTH_TOKEN: '', SENTRY_DISABLE_AUTO_UPLOAD: 'true' };
  }
  const problems = sentryDsnProblems(dsn);
  if (problems.length) throw new Error(`Verification build: ${problems.join('; ')}`);
  return { EXPO_PUBLIC_SENTRY_DSN: dsn, EXPO_PUBLIC_SENTRY_ENVIRONMENT: 'verification', EXPO_PUBLIC_SENTRY_VERIFICATION: '1',
    SENTRY_AUTH_TOKEN: uploadToken(token), SENTRY_DISABLE_AUTO_UPLOAD: 'false' };
}

function releaseSentryEnv(dsn, token) {
  return { EXPO_PUBLIC_SENTRY_DSN: dsn, EXPO_PUBLIC_SENTRY_ENVIRONMENT: '', EXPO_PUBLIC_SENTRY_VERIFICATION: '',
    SENTRY_AUTH_TOKEN: uploadToken(token), SENTRY_DISABLE_AUTO_UPLOAD: 'false' };
}

module.exports = { SENTRY_PROJECT_ID, SENTRY_TOKEN_CREDENTIAL, sentryDsnProblems, bundleHasSentryDsn, e2eSentryEnv, releaseSentryEnv };

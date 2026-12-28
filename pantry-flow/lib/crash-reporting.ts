// KAN-104: Sentry crash and error reporting (owner decisions 2026-11-29: Sentry with EU event storage,
// project "pantryflow", crashes and unhandled errors only). KAN-345 (owner decision 2026-12-25) adds one
// handled case: a failed read or write of the saved language, sent as a warning. The SDK is passed in,
// so this module stays testable without the native module.
import { scrubBreadcrumb, scrubEvent } from './crash-scrub';

export type CrashEnv = {
  EXPO_PUBLIC_SENTRY_DSN?: string;
  EXPO_PUBLIC_SENTRY_ENVIRONMENT?: string;
  EXPO_PUBLIC_SENTRY_VERIFICATION?: string;
};

// Integrations that would send more than errors: tracing, replay, feedback, failed HTTP requests,
// screenshots and the view hierarchy, frame and stall tracking, app start, navigation spans.
const EXCLUDED_INTEGRATIONS = new Set([
  'ReactNativeTracing', 'ReactNavigation', 'AppStart', 'NativeFrames', 'StallTracking', 'UserInteraction',
  'MobileReplay', 'Feedback', 'HttpClient', 'Screenshot', 'ViewHierarchy', 'Profiling', 'HermesProfiling', 'Spotlight',
]);

// Null when the build has no DSN: test builds and local development report nothing.
export function crashReportingOptions(env: CrashEnv) {
  const dsn = env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) return null;
  return {
    dsn,
    // Only the separate verification build reports elsewhere (KAN-104 verification).
    environment: env.EXPO_PUBLIC_SENTRY_ENVIRONMENT === 'verification' ? 'verification' : 'production-beta',
    sendDefaultPii: false,
    enableAutoSessionTracking: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableCaptureFailedRequests: false,
    enableLogs: false,
    enableAppStartTracking: false,
    enableNativeFramesTracking: false,
    enableStallTracking: false,
    enableUserInteractionTracing: false,
    // tracesSampleRate, profilesSampleRate and the replay rates stay unset: no tracing, profiling or replay.
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
    integrations: <T extends { name: string }>(defaults: T[]) => defaults.filter(integration => !EXCLUDED_INTEGRATIONS.has(integration.name)),
  };
}

let initialized = false;
const reported = new Set<string>();

export function initCrashReporting(sdk: { init: (options: never) => unknown }, env: CrashEnv): boolean {
  const options = crashReportingOptions(env);
  if (!options) return false;
  sdk.init(options as never);
  initialized = true;
  return true;
}

// The same error again (Try again, then the same failure): name, message and the frames where it was thrown. Frames further
// down are React's own and can differ between the first render and a retry.
function reportKey(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const frames = (error.stack ?? '').split('\n').filter(line => line.trimStart().startsWith('at ')).slice(0, 3);
  return [error.name, error.message, ...frames].join('\n');
}

// KAN-341: a render error caught by the error screen. It is reported like a crash (level fatal, unhandled), so the alert rule for new
// high-priority issues (KAN-336) fires for it. It passes beforeSend like every event; scrubEvent keeps only its allowlisted contexts,
// so the component stack does not leave the phone today. Once per error and session, and never without a DSN.
export function reportRenderError(
  sdk: { captureException: (error: unknown, hint: never) => unknown },
  error: unknown,
  componentStack: string | null | undefined,
): void {
  if (!initialized) return;
  // Reporting runs while the error screen is coming up: it must never throw.
  try {
    const key = reportKey(error);
    if (reported.has(key)) return;
    reported.add(key);
    sdk.captureException(error, {
      captureContext: { level: 'fatal', contexts: { react: { componentStack: componentStack ?? '' } } },
      mechanism: { type: 'react.errorboundary', handled: false },
    } as never);
  } catch {
    // Nothing to do: the screen is what the user needs.
  }
}

// KAN-345: a failure the app handles and carries on from. Reported as a warning, not as a crash, once per call site, error name and
// session, and never without a DSN. It passes beforeSend like every event.
export function reportHandledError(
  sdk: { captureException: (error: unknown, hint: never) => unknown },
  site: 'language-read' | 'language-write' | 'shopping-view-write',
  error: unknown,
): void {
  if (!initialized) return;
  // The caller is already handling a failure: reporting it must never add one.
  try {
    const key = ['handled', site, error instanceof Error ? error.name : typeof error].join('\n');
    if (reported.has(key)) return;
    reported.add(key);
    sdk.captureException(error, {
      captureContext: { level: 'warning', tags: { handled_site: site } },
      mechanism: { type: 'generic', handled: true },
    } as never);
  } catch {
    // Nothing to do: the app carries on without the report.
  }
}

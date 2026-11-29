// KAN-104: Sentry crash and error reporting (owner decisions 2026-11-29: Sentry with EU event storage,
// project "pantryflow", crashes and unhandled errors only). The SDK is passed in, so this module stays
// testable without the native module.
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

export function initCrashReporting(sdk: { init: (options: never) => unknown }, env: CrashEnv): boolean {
  const options = crashReportingOptions(env);
  if (!options) return false;
  sdk.init(options as never);
  return true;
}

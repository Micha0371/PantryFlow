// KAN-104: Expo's Metro config with Sentry's serializer, which gives every bundle and its source map the
// same debug ID, so Sentry can match uploaded source maps to release stack traces.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);

'use strict';
// Keeps the open screen when the user changes the system font size (KAN-270).
// Expo's template MainActivity does not list fontScale in android:configChanges, so Android
// recreates the activity and the app restarts on the first screen. React Native already
// re-lays out in place once the activity is kept, so declaring fontScale is the whole fix.
const { withAndroidManifest } = require('@expo/config-plugins');

const FONT_SCALE_PLUGIN = './plugins/with-font-scale-config.cjs';

// The launcher activity is found by its intent filter: the prebuild names it ".MainActivity",
// the merged manifest "com.householdkit.pantryflow.MainActivity".
function launcherActivity(application) {
  return (application?.activity || []).find(activity => (activity['intent-filter'] || []).some(filter =>
    (filter.action || []).some(action => action.$['android:name'] === 'android.intent.action.MAIN')
    && (filter.category || []).some(category => category.$['android:name'] === 'android.intent.category.LAUNCHER')));
}

function configChanges(activity) {
  return (activity.$?.['android:configChanges'] || '').split('|').filter(Boolean);
}

function hasFontScale(activity) {
  return configChanges(activity).includes('fontScale');
}

function applyFontScaleConfigChanges(manifest) {
  const activity = launcherActivity(manifest.manifest.application?.[0]);
  if (!activity) throw new Error('AndroidManifest.xml has no launcher activity');
  if (!hasFontScale(activity)) {
    activity.$['android:configChanges'] = [...configChanges(activity), 'fontScale'].join('|');
  }
  return manifest;
}

function withFontScaleConfig(config) {
  return withAndroidManifest(config, modConfig => {
    applyFontScaleConfigChanges(modConfig.modResults);
    return modConfig;
  });
}

module.exports = withFontScaleConfig;
module.exports.applyFontScaleConfigChanges = applyFontScaleConfigChanges;
module.exports.launcherActivity = launcherActivity;
module.exports.hasFontScale = hasFontScale;
module.exports.FONT_SCALE_PLUGIN = FONT_SCALE_PLUGIN;

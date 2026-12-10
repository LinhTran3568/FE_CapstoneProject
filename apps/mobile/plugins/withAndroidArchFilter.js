const { withGradleProperties } = require('@expo/config-plugins');

/**
 * Restricts Android native builds to real phone ABIs (arm64-v8a, armeabi-v7a),
 * excluding x86/x86_64 emulator binaries to cut APK size roughly in half.
 */
module.exports = function withAndroidArchFilter(config) {
  return withGradleProperties(config, (cfg) => {
    const archKey = 'reactNativeArchitectures';
    const existing = cfg.modResults.find(
      (item) => item.type === 'property' && item.key === archKey
    );
    if (existing) {
      existing.value = 'arm64-v8a,armeabi-v7a';
    } else {
      cfg.modResults.push({
        type: 'property',
        key: archKey,
        value: 'arm64-v8a,armeabi-v7a',
      });
    }
    return cfg;
  });
};

import { withAndroidManifest, type ConfigPlugin } from '@expo/config-plugins';

export interface KukaEscPosPluginOptions {
  /**
   * Include legacy Android <= 11 location permission required for Bluetooth Classic discovery.
   * Defaults to true.
   */
  includeLegacyLocationPermission?: boolean;
}

const withKukaEscPos: ConfigPlugin<KukaEscPosPluginOptions | void> = (
  config,
  options,
) => {
  const includeLegacyLocation = options?.includeLegacyLocationPermission ?? true;

  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const permissions = manifest['uses-permission'] ?? [];

    const ensurePermission = (
      name: string,
      extraAttrs: Record<string, string> = {},
    ) => {
      const existing = permissions.find((p) => p.$?.['android:name'] === name);
      if (existing) {
        Object.assign(existing.$, extraAttrs);
      } else {
        permissions.push({
          $: {
            'android:name': name,
            ...extraAttrs,
          },
        });
      }
    };

    ensurePermission('android.permission.BLUETOOTH', {
      'android:maxSdkVersion': '30',
    });
    ensurePermission('android.permission.BLUETOOTH_ADMIN', {
      'android:maxSdkVersion': '30',
    });
    if (includeLegacyLocation) {
      ensurePermission('android.permission.ACCESS_FINE_LOCATION', {
        'android:maxSdkVersion': '30',
      });
    }
    ensurePermission('android.permission.BLUETOOTH_SCAN', {
      'android:usesPermissionFlags': 'neverForLocation',
    });
    ensurePermission('android.permission.BLUETOOTH_CONNECT');

    manifest['uses-permission'] = permissions;
    return modConfig;
  });
};

export default withKukaEscPos;

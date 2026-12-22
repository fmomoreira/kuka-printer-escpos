import { withAndroidManifest, type ConfigPlugin } from '@expo/config-plugins';

export interface KukaEscPosPluginOptions {
  /**
   * Include legacy Android <= 11 location permission required for Bluetooth Classic discovery.
   * Defaults to true. When this plugin adds the permission, it is capped at API 30.
   * An existing host `ACCESS_FINE_LOCATION` declaration is never rewritten or downgraded.
   */
  includeLegacyLocationPermission?: boolean;
}

const FINE_LOCATION = 'android.permission.ACCESS_FINE_LOCATION';

const withKukaEscPos: ConfigPlugin<KukaEscPosPluginOptions | void> = (
  config,
  options,
) => {
  const includeLegacyLocation = options?.includeLegacyLocationPermission ?? true;

  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const permissions = manifest['uses-permission'] ?? [];

    const findPermission = (name: string) =>
      permissions.find((entry) => entry.$?.['android:name'] === name);

    const ensurePermission = (
      name: string,
      extraAttrs: Record<string, string> = {},
    ) => {
      const existing = findPermission(name);
      if (existing) {
        Object.assign(existing.$, extraAttrs);
        return;
      }
      permissions.push({
        $: {
          'android:name': name,
          ...extraAttrs,
        },
      });
    };

    ensurePermission('android.permission.BLUETOOTH', {
      'android:maxSdkVersion': '30',
    });
    ensurePermission('android.permission.BLUETOOTH_ADMIN', {
      'android:maxSdkVersion': '30',
    });

    // GPS/maps apps declare ACCESS_FINE_LOCATION with no maxSdkVersion.
    // Stamping maxSdkVersion="30" onto that entry hides the permission on
    // Android 12+ and breaks location. Only add the legacy cap when the
    // host manifest does not already declare the permission.
    if (includeLegacyLocation && !findPermission(FINE_LOCATION)) {
      const legacyLocationAttrs: Record<string, string> = {
        'android:maxSdkVersion': '30',
      };
      permissions.push({
        $: {
          'android:name': FINE_LOCATION,
          ...legacyLocationAttrs,
        },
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

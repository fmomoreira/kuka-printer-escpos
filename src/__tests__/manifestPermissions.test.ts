import { describe, expect, it, vi } from 'vitest';

vi.mock('@expo/config-plugins', () => ({
  withAndroidManifest: (
    config: { modResults: { manifest: Manifest } },
    action: (config: { modResults: { manifest: Manifest } }) => unknown,
  ) => action(config),
}));

import withKukaEscPos from '../../plugin/src/index';

interface Permission {
  $: Record<string, string>;
}

interface Manifest {
  'uses-permission'?: Permission[];
}

const FINE_LOCATION = 'android.permission.ACCESS_FINE_LOCATION';
const BLUETOOTH_SCAN = 'android.permission.BLUETOOTH_SCAN';
const BLUETOOTH_CONNECT = 'android.permission.BLUETOOTH_CONNECT';

function apply(
  permissions?: Permission[],
  options?: { includeLegacyLocationPermission?: boolean },
): Permission[] {
  const config = {
    modResults: {
      manifest: {
        'uses-permission': permissions,
      },
    },
  };
  const result = withKukaEscPos(config as never, options) as unknown as typeof config;
  return result.modResults.manifest['uses-permission'] ?? [];
}

function named(permissions: Permission[], name: string): Permission[] {
  return permissions.filter((entry) => entry.$['android:name'] === name);
}

describe('config plugin ACCESS_FINE_LOCATION', () => {
  it('does not downgrade an existing fine-location permission', () => {
    const location: Permission = {
      $: { 'android:name': FINE_LOCATION },
    };
    const permissions = apply([location]);

    expect(named(permissions, FINE_LOCATION)).toEqual([location]);
    expect(location.$).toEqual({ 'android:name': FINE_LOCATION });
    expect(location.$).not.toHaveProperty('android:maxSdkVersion');
  });

  it('preserves a host maxSdkVersion instead of rewriting it to 30', () => {
    const location: Permission = {
      $: { 'android:name': FINE_LOCATION, 'android:maxSdkVersion': '29' },
    };
    apply([location]);
    expect(location.$['android:maxSdkVersion']).toBe('29');
  });

  it('adds a legacy fine-location permission only when the host has none', () => {
    const added = named(apply([]), FINE_LOCATION);
    expect(added).toHaveLength(1);
    expect(added[0].$['android:maxSdkVersion']).toBe('30');

    const skipped = apply(undefined, { includeLegacyLocationPermission: false });
    expect(named(skipped, FINE_LOCATION)).toHaveLength(0);
  });

  it('keeps an existing fine-location entry when the legacy flag is off', () => {
    const location: Permission = { $: { 'android:name': FINE_LOCATION } };
    const permissions = apply([location], { includeLegacyLocationPermission: false });
    expect(named(permissions, FINE_LOCATION)).toEqual([location]);
    expect(location.$).not.toHaveProperty('android:maxSdkVersion');
  });

  it('adds Bluetooth permissions once and keeps neverForLocation on scan', () => {
    const once = apply([]);
    expect(named(once, BLUETOOTH_CONNECT)).toHaveLength(1);
    expect(named(once, BLUETOOTH_SCAN)).toHaveLength(1);
    expect(named(once, BLUETOOTH_SCAN)[0].$['android:usesPermissionFlags']).toBe(
      'neverForLocation',
    );
    expect(named(once, 'android.permission.BLUETOOTH')[0].$['android:maxSdkVersion']).toBe('30');
    expect(named(once, 'android.permission.BLUETOOTH_ADMIN')[0].$['android:maxSdkVersion']).toBe(
      '30',
    );

    const again = apply(once);
    expect(named(again, BLUETOOTH_CONNECT)).toHaveLength(1);
    expect(named(again, BLUETOOTH_SCAN)).toHaveLength(1);
    expect(named(again, FINE_LOCATION)).toHaveLength(1);

    const existingScan: Permission = { $: { 'android:name': BLUETOOTH_SCAN } };
    const merged = apply([existingScan]);
    expect(named(merged, BLUETOOTH_SCAN)).toHaveLength(1);
    expect(existingScan.$['android:usesPermissionFlags']).toBe('neverForLocation');
  });
});

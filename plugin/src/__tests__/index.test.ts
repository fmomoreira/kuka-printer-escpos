import { AndroidConfig, type ExportedConfig, type ExportedConfigWithProps } from '@expo/config-plugins';
import { describe, expect, it } from 'vitest';
import withKukaEscPos, { type KukaEscPosPluginOptions } from '../index';

type AndroidManifest = AndroidConfig.Manifest.AndroidManifest;
type ManifestPermission = AndroidConfig.Manifest.ManifestUsesPermission;

const PERMISSIONS = {
  bluetooth: 'android.permission.BLUETOOTH',
  bluetoothAdmin: 'android.permission.BLUETOOTH_ADMIN',
  bluetoothScan: 'android.permission.BLUETOOTH_SCAN',
  bluetoothConnect: 'android.permission.BLUETOOTH_CONNECT',
  fineLocation: 'android.permission.ACCESS_FINE_LOCATION',
} as const;

function createManifest(permissions?: ManifestPermission[]): AndroidManifest {
  return {
    manifest: {
      $: {
        'xmlns:android': 'http://schemas.android.com/apk/res/android',
      },
      queries: [],
      ...(permissions ? { 'uses-permission': permissions } : {}),
    },
  };
}

function attr(entry: ManifestPermission, key: string): string | undefined {
  return (entry.$ as Record<string, string | undefined>)[key];
}

function permissionsOf(manifest: AndroidManifest): ManifestPermission[] {
  return manifest.manifest['uses-permission'] ?? [];
}

function findPermission(manifest: AndroidManifest, name: string): ManifestPermission[] {
  return permissionsOf(manifest).filter((entry) => entry.$['android:name'] === name);
}

async function renderManifest(
  options?: KukaEscPosPluginOptions,
  manifest: AndroidManifest = createManifest(),
): Promise<AndroidManifest> {
  const config: ExportedConfig = {
    name: 'Kuka Printer',
    slug: 'kuka-printer',
  };
  const withMods = withKukaEscPos(config, options) as ExportedConfig;
  const manifestMod = withMods.mods?.android?.manifest;
  if (!manifestMod) {
    throw new Error('Expected the plugin to register an Android manifest mod');
  }

  const modConfig: ExportedConfigWithProps<AndroidManifest> = {
    ...withMods,
    modResults: manifest,
    modRawConfig: config,
    modRequest: {
      projectRoot: '/app',
      platformProjectRoot: '/app/android',
      modName: 'manifest',
      platform: 'android',
      introspect: true,
    },
  };

  const rendered = await manifestMod(modConfig);
  return rendered.modResults;
}

function expectCoreBluetoothPermissions(manifest: AndroidManifest): void {
  const bluetooth = findPermission(manifest, PERMISSIONS.bluetooth);
  const bluetoothAdmin = findPermission(manifest, PERMISSIONS.bluetoothAdmin);
  const bluetoothScan = findPermission(manifest, PERMISSIONS.bluetoothScan);
  const bluetoothConnect = findPermission(manifest, PERMISSIONS.bluetoothConnect);

  expect(bluetooth).toHaveLength(1);
  expect(attr(bluetooth[0], 'android:maxSdkVersion')).toBe('30');

  expect(bluetoothAdmin).toHaveLength(1);
  expect(attr(bluetoothAdmin[0], 'android:maxSdkVersion')).toBe('30');

  expect(bluetoothScan).toHaveLength(1);
  expect(attr(bluetoothScan[0], 'android:usesPermissionFlags')).toBe('neverForLocation');

  expect(bluetoothConnect).toHaveLength(1);
  expect(attr(bluetoothConnect[0], 'android:maxSdkVersion')).toBeUndefined();
  expect(attr(bluetoothConnect[0], 'android:usesPermissionFlags')).toBeUndefined();
}

describe('withKukaEscPos', () => {
  it('injects Android 12+ and legacy Bluetooth permissions by default', async () => {
    const manifest = await renderManifest();

    expectCoreBluetoothPermissions(manifest);
    expect(findPermission(manifest, PERMISSIONS.fineLocation)).toHaveLength(1);
    expect(attr(findPermission(manifest, PERMISSIONS.fineLocation)[0], 'android:maxSdkVersion')).toBe(
      '30',
    );
    expect(permissionsOf(manifest)).toHaveLength(5);
  });

  it('adds ACCESS_FINE_LOCATION limited to SDK 30 when includeLegacyLocationPermission is true', async () => {
    const manifest = await renderManifest({ includeLegacyLocationPermission: true });
    const location = findPermission(manifest, PERMISSIONS.fineLocation);

    expectCoreBluetoothPermissions(manifest);
    expect(location).toHaveLength(1);
    expect(attr(location[0], 'android:maxSdkVersion')).toBe('30');
  });

  it('omits ACCESS_FINE_LOCATION when includeLegacyLocationPermission is false', async () => {
    const manifest = await renderManifest({ includeLegacyLocationPermission: false });

    expectCoreBluetoothPermissions(manifest);
    expect(findPermission(manifest, PERMISSIONS.fineLocation)).toHaveLength(0);
    expect(permissionsOf(manifest)).toHaveLength(4);
  });

  it('leaves an existing ACCESS_FINE_LOCATION untouched when legacy location is disabled', async () => {
    const manifest = await renderManifest(
      { includeLegacyLocationPermission: false },
      createManifest([
        { $: { 'android:name': 'android.permission.INTERNET' } },
        { $: { 'android:name': PERMISSIONS.fineLocation } },
      ]),
    );
    const location = findPermission(manifest, PERMISSIONS.fineLocation);

    expect(findPermission(manifest, 'android.permission.INTERNET')).toHaveLength(1);
    expect(location).toHaveLength(1);
    expect(attr(location[0], 'android:maxSdkVersion')).toBeUndefined();
    expectCoreBluetoothPermissions(manifest);
  });
});

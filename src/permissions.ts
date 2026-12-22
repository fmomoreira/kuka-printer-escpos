import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Requests the Android Bluetooth permissions required by this module.
 * API 31+ asks for BLUETOOTH_CONNECT and BLUETOOTH_SCAN.
 * API 30 and below ask for ACCESS_FINE_LOCATION (discovery on legacy Android).
 * Returns false on non-Android platforms and when the user denies or the request throws.
 */
export async function requestBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const apiLevel = Number(Platform.Version);

  try {
    if (apiLevel >= 31) {
      const res = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      ]);
      return (
        res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] ===
          PermissionsAndroid.RESULTS.GRANTED &&
        res[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] ===
          PermissionsAndroid.RESULTS.GRANTED
      );
    }

    const loc = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );
    return loc === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

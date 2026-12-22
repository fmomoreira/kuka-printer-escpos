import type { BluetoothDevice } from './types';

/** Substrings that commonly appear in Bluetooth thermal printer names. */
export const THERMAL_NAME_KEYWORDS = [
  'printer',
  'mtp',
  'mpt',
  'pt-210',
  'pt210',
  'pos',
  'rpp',
  '58',
  '80',
  'thermal',
  'elgin',
  'bematech',
  'xprinter',
  'goojprt',
  'innerprinter',
  'mini',
] as const;

/**
 * Picks a paired thermal printer. A single paired device is returned as-is.
 * Otherwise the first device whose name contains a known printer keyword wins.
 */
export function guessThermalPrinter(
  devices: readonly BluetoothDevice[],
): BluetoothDevice | null {
  if (devices.length === 0) return null;
  if (devices.length === 1) return devices[0];
  for (const device of devices) {
    const lower = device.name.toLowerCase();
    if (THERMAL_NAME_KEYWORDS.some((keyword) => lower.includes(keyword))) {
      return device;
    }
  }
  return null;
}

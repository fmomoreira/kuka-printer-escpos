import { describe, expect, it, vi } from 'vitest';
import { bytesToBase64 } from '../encoding';
import { KukaPrinterClient, type NativeKukaEscPos } from '../printer';

vi.mock('react-native', () => ({
  NativeModules: {},
  PermissionsAndroid: {
    PERMISSIONS: {
      BLUETOOTH_CONNECT: 'android.permission.BLUETOOTH_CONNECT',
      BLUETOOTH_SCAN: 'android.permission.BLUETOOTH_SCAN',
      ACCESS_FINE_LOCATION: 'android.permission.ACCESS_FINE_LOCATION',
    },
    RESULTS: { GRANTED: 'granted' },
    requestMultiple: vi.fn(),
    request: vi.fn(),
  },
  Platform: { OS: 'android', Version: 34 },
}));

function createMockNative(overrides: Partial<NativeKukaEscPos> = {}): NativeKukaEscPos {
  return {
    isBluetoothEnabled: vi.fn().mockResolvedValue(true),
    getPairedDevices: vi.fn().mockResolvedValue([]),
    discoverDevices: vi.fn().mockResolvedValue([]),
    openBluetoothSettings: vi.fn().mockResolvedValue(true),
    isConnected: vi.fn().mockResolvedValue(true),
    connect: vi.fn().mockResolvedValue(true),
    disconnect: vi.fn().mockResolvedValue(true),
    writeRawBase64: vi.fn().mockResolvedValue(true),
    encodeImageBase64ToEscPos: vi
      .fn()
      .mockResolvedValue(bytesToBase64(new Uint8Array([0x1d, 0x76, 0x30, 0x00]))),
    encodeDrawableToEscPos: vi
      .fn()
      .mockResolvedValue(bytesToBase64(new Uint8Array([0x1d, 0x76, 0x30, 0x00]))),
    clearImageCache: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

describe('KukaPrinterClient', () => {
  it('encodes Base64 images using 58mm/80mm paper specs and turbo defaults', async () => {
    const mock = createMockNative();
    const client = new KukaPrinterClient(mock);

    const out = await client.encodeImageBase64('iVBORw0KGgo=', {
      paper: '80mm',
      maxWidthPx: 320,
      align: 'center',
    });

    expect(Array.from(out)).toEqual([0x1d, 0x76, 0x30, 0x00]);
    expect(mock.encodeImageBase64ToEscPos).toHaveBeenCalledWith(
      'iVBORw0KGgo=',
      320,
      576,
      'center',
      true,
      true,
      1.15,
      'gs_v_0',
      128,
    );
  });

  it('auto-reconnects and retries once when a write fails on a sleeping printer', async () => {
    const writeRawBase64 = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const mock = createMockNative({
      isConnected: vi.fn().mockResolvedValue(true),
      connect: vi.fn().mockResolvedValue(true),
      writeRawBase64,
    });
    const client = new KukaPrinterClient(mock);

    const ok = await client.writeRawBytes(new Uint8Array([0x1b, 0x40]), {
      speed: 'turbo',
      autoReconnectMac: 'AA:BB:CC:DD:EE:FF',
    });

    expect(ok).toBe(true);
    expect(mock.connect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
    expect(writeRawBase64).toHaveBeenCalledTimes(2);
    expect(writeRawBase64).toHaveBeenCalledWith(
      bytesToBase64(new Uint8Array([0x1b, 0x40])),
      1024,
      2,
    );
  });

  it('identifies paired thermal printers automatically', () => {
    const client = new KukaPrinterClient(createMockNative());
    const guess = client.guessThermalPrinter([
      { name: 'JBL Flip 6', mac: '11:22:33:44:55:66', bonded: true },
      { name: 'MTP-II', mac: 'AA:BB:CC:DD:EE:FF', bonded: true },
    ]);
    expect(guess?.mac).toBe('AA:BB:CC:DD:EE:FF');
  });
});

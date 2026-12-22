import { describe, expect, it, vi } from 'vitest';
import { PermissionsAndroid, Platform } from 'react-native';
import { EscPosBuilder } from '../builder';
import { guessThermalPrinter, THERMAL_NAME_KEYWORDS } from '../deviceMatcher';
import { bytesToBase64 } from '../encoding';
import { KukaPrinterError } from '../errors';
import {
  DEFAULT_MAX_IMAGE_BASE64_CHARS,
  DEFAULT_MAX_WRITE_BYTES,
  KukaPrinterClient,
  type NativeKukaEscPos,
} from '../printer';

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

    expect(guessThermalPrinter([])).toBeNull();
    const only = { name: 'Headphones', mac: 'AA:BB:CC:DD:EE:01', bonded: true };
    expect(guessThermalPrinter([only])).toBe(only);
    expect(
      guessThermalPrinter([
        only,
        { name: 'Keyboard', mac: 'AA:BB:CC:DD:EE:02', bonded: false },
      ]),
    ).toBeNull();
    expect(THERMAL_NAME_KEYWORDS).toContain('pt-210');
    expect(
      guessThermalPrinter([
        only,
        { name: 'ELGIN i9', mac: 'AA:BB:CC:DD:EE:03', bonded: true },
      ])?.mac,
    ).toBe('AA:BB:CC:DD:EE:03');
  });

  it('requests Bluetooth permissions for API 31+, API 30, and request failures', async () => {
    const requestMultiple = PermissionsAndroid.requestMultiple as unknown as ReturnType<typeof vi.fn>;
    const request = PermissionsAndroid.request as unknown as ReturnType<typeof vi.fn>;
    const client = new KukaPrinterClient(createMockNative());

    Platform.OS = 'android';
    Platform.Version = 31;
    requestMultiple.mockResolvedValueOnce({
      'android.permission.BLUETOOTH_CONNECT': 'granted',
      'android.permission.BLUETOOTH_SCAN': 'granted',
    });
    await expect(client.requestPermissions()).resolves.toBe(true);
    expect(requestMultiple).toHaveBeenCalledWith([
      'android.permission.BLUETOOTH_CONNECT',
      'android.permission.BLUETOOTH_SCAN',
    ]);

    requestMultiple.mockResolvedValueOnce({
      'android.permission.BLUETOOTH_CONNECT': 'granted',
      'android.permission.BLUETOOTH_SCAN': 'denied',
    });
    await expect(client.requestPermissions()).resolves.toBe(false);

    Platform.Version = 30;
    request.mockResolvedValueOnce('granted');
    await expect(client.requestPermissions()).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith('android.permission.ACCESS_FINE_LOCATION');

    Platform.Version = 34;
    requestMultiple.mockRejectedValueOnce(new Error('activity gone'));
    await expect(client.requestPermissions()).resolves.toBe(false);

    Platform.OS = 'android';
    Platform.Version = 34;
  });

  it('prints queued jobs in FIFO order without interleaving reconnects', async () => {
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const events: string[] = [];
    const writeRawBase64 = vi.fn(async (payload: string) => {
      events.push(`write:${payload}`);
      if (events.length === 1) await gate;
      return true;
    });
    const encodeImageBase64ToEscPos = vi.fn(async () => {
      events.push('encode');
      return bytesToBase64(new Uint8Array([0x99]));
    });
    const client = new KukaPrinterClient(
      createMockNative({
        writeRawBase64,
        encodeImageBase64ToEscPos,
        isConnected: vi.fn().mockResolvedValue(true),
      }),
    );

    const first = client.writeRawBytes(new Uint8Array([0x01]));
    const image = client.printImageBase64('aW1n');
    const built = client.printBuilder(new EscPosBuilder().raw([0x03]));

    try {
      await vi.waitFor(() => {
        expect(events).toEqual([`write:${bytesToBase64(new Uint8Array([0x01]))}`]);
      });
      releaseFirst();
      await Promise.all([first, image, built]);
    } finally {
      releaseFirst();
    }

    expect(events[0]).toBe(`write:${bytesToBase64(new Uint8Array([0x01]))}`);
    expect(events[1]).toBe('encode');
    expect(events[2]?.startsWith('write:')).toBe(true);
    expect(events[3]).toBe(`write:${bytesToBase64(new Uint8Array([0x03]))}`);
    expect(events).toHaveLength(4);
  });

  it('continues the print queue after a write rejects', async () => {
    const writeRawBase64 = vi
      .fn()
      .mockRejectedValueOnce(new Error('socket down'))
      .mockResolvedValueOnce(true);
    const client = new KukaPrinterClient(
      createMockNative({
        writeRawBase64,
        isConnected: vi.fn().mockResolvedValue(true),
      }),
    );

    const first = client.writeRawBytes(new Uint8Array([1]));
    const second = client.writeRawBytes(new Uint8Array([2]));
    await expect(first).rejects.toThrow('socket down');
    await expect(second).resolves.toBe(true);
    expect(writeRawBase64).toHaveBeenCalledTimes(2);
  });

  it('serializes 3+ connect calls, normalizes MACs, and skips a live session', async () => {
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const macs: string[] = [];
    const connect = vi.fn(async (mac: string) => {
      macs.push(mac);
      if (macs.length === 1) await gate;
      return true;
    });
    const client = new KukaPrinterClient(
      createMockNative({
        connect,
        isConnected: vi.fn().mockResolvedValue(true),
      }),
    );

    const first = client.connect('aa:bb:cc:dd:ee:01');
    const second = client.connect('AA:BB:CC:DD:EE:02');
    const third = client.connect('  aa:bb:cc:dd:ee:03  ');
    try {
      await vi.waitFor(() => {
        expect(macs).toEqual(['AA:BB:CC:DD:EE:01']);
      });
      releaseFirst();
      await expect(Promise.all([first, second, third])).resolves.toEqual([true, true, true]);
    } finally {
      releaseFirst();
    }
    expect(macs).toEqual([
      'AA:BB:CC:DD:EE:01',
      'AA:BB:CC:DD:EE:02',
      'AA:BB:CC:DD:EE:03',
    ]);

    connect.mockClear();
    await client.connect('aa:bb:cc:dd:ee:03');
    expect(connect).not.toHaveBeenCalled();
    expect(client.getConnectedMac()).toBe('AA:BB:CC:DD:EE:03');

    await client.connect('AA:BB:CC:DD:EE:03', { force: true });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:03');
  });

  it('rejects invalid MAC addresses before touching the native module', async () => {
    const connect = vi.fn().mockResolvedValue(true);
    const client = new KukaPrinterClient(createMockNative({ connect }));
    await expect(client.connect('not-a-mac')).rejects.toBeInstanceOf(KukaPrinterError);
    await expect(client.connect('GG:BB:CC:DD:EE:FF')).rejects.toMatchObject({
      name: 'KukaPrinterError',
      code: 'INVALID_MAC',
    });
    await expect(client.connect('AA:BB:CC:DD:EE')).rejects.toMatchObject({
      code: 'INVALID_MAC',
    });
    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects oversized payloads and malformed native image data', async () => {
    const mock = createMockNative({
      isConnected: vi.fn().mockResolvedValue(true),
    });
    const limited = new KukaPrinterClient(mock, {
      maxWriteBytes: 4,
      maxImageBase64Chars: 8,
    });
    await expect(limited.writeRawBytes(new Uint8Array(5))).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(mock.writeRawBase64).not.toHaveBeenCalled();
    await expect(limited.writeRawBytes(new Uint8Array(4))).resolves.toBe(true);

    await expect(limited.encodeImageBase64('123456789')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(mock.encodeImageBase64ToEscPos).not.toHaveBeenCalled();

    const defaults = new KukaPrinterClient(createMockNative());
    await expect(
      defaults.writeRawBytes(new Uint8Array(DEFAULT_MAX_WRITE_BYTES + 1)),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      defaults.encodeImageBase64('A'.repeat(DEFAULT_MAX_IMAGE_BASE64_CHARS + 1)),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    const broken = new KukaPrinterClient(
      createMockNative({
        encodeImageBase64ToEscPos: vi.fn().mockResolvedValue('****'),
      }),
    );
    await expect(broken.encodeImageBase64('QQ==')).rejects.toMatchObject({
      code: 'IMAGE_ENCODE_ERROR',
    });
  });

  it('throws PLATFORM_UNSUPPORTED on non-Android platforms and keeps isAvailable false', async () => {
    Platform.OS = 'ios';
    try {
      const client = new KukaPrinterClient(createMockNative());
      expect(client.isAvailable()).toBe(false);
      await expect(client.connect('AA:BB:CC:DD:EE:FF')).rejects.toMatchObject({
        code: 'PLATFORM_UNSUPPORTED',
      });
      await expect(client.writeRawBytes(new Uint8Array([1]))).rejects.toMatchObject({
        code: 'PLATFORM_UNSUPPORTED',
      });
      await expect(client.encodeImageBase64('QQ==')).rejects.toMatchObject({
        code: 'PLATFORM_UNSUPPORTED',
      });
      await expect(client.printBuilder(new EscPosBuilder().line('Hi'))).rejects.toMatchObject({
        code: 'PLATFORM_UNSUPPORTED',
      });
      await expect(client.requestPermissions()).resolves.toBe(false);
    } finally {
      Platform.OS = 'android';
      Platform.Version = 34;
    }
  });
});

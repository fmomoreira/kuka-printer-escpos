import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { EscPosBuilder } from './builder';
import { base64ToBytes, bytesToBase64 } from './encoding';
import {
  PAPER_SPECS,
  SPEED_PRESETS,
  type BluetoothDevice,
  type ImageEncodeOptions,
  type WriteOptions,
} from './types';

export interface NativeKukaEscPos {
  isBluetoothEnabled(): Promise<boolean>;
  getPairedDevices(): Promise<BluetoothDevice[]>;
  discoverDevices(durationMs: number): Promise<BluetoothDevice[]>;
  openBluetoothSettings(): Promise<boolean>;
  isConnected(): Promise<boolean>;
  connect(mac: string): Promise<boolean>;
  disconnect(): Promise<boolean>;
  writeRawBase64(
    base64Payload: string,
    chunkSize: number,
    delayMs: number,
  ): Promise<boolean>;
  encodeImageBase64ToEscPos(
    imageBase64: string,
    maxWidthPx: number,
    paperWidthPx: number,
    align: string,
    dithering: boolean,
    cropTransparent: boolean,
    contrastBoost: number,
    protocol: string,
    stripHeightPx: number,
  ): Promise<string>;
  encodeDrawableToEscPos(
    drawableName: string,
    maxWidthPx: number,
    paperWidthPx: number,
    align: string,
    dithering: boolean,
    cropTransparent: boolean,
    contrastBoost: number,
    protocol: string,
    stripHeightPx: number,
  ): Promise<string>;
  clearImageCache(): Promise<boolean>;
}

const THERMAL_NAME_KEYWORDS = [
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
];

function getNativeModule(override?: NativeKukaEscPos): NativeKukaEscPos | undefined {
  if (override) return override;
  return NativeModules?.KukaEscPos as NativeKukaEscPos | undefined;
}

function assertNativeModule(override?: NativeKukaEscPos): NativeKukaEscPos {
  const mod = getNativeModule(override);
  if (!mod) {
    throw new Error(
      '[@kuka-printer/escpos] Native Android module "KukaEscPos" is not linked. ' +
        'Make sure you are running a native Android build (Expo Dev Client / prebuild / RN CLI), not Expo Go.',
    );
  }
  return mod;
}

/**
 * High-level Bluetooth Classic SPP & ESC/POS printer controller.
 */
export class KukaPrinterClient {
  private readonly nativeOverride?: NativeKukaEscPos;
  private inFlightConnect: Promise<boolean> | null = null;
  private connectedMac: string | null = null;

  constructor(nativeOverride?: NativeKukaEscPos) {
    this.nativeOverride = nativeOverride;
  }

  /** Returns true when the native Android module is linked and available. */
  isAvailable(): boolean {
    if (this.nativeOverride) return true;
    return Platform.OS === 'android' && Boolean(getNativeModule());
  }

  /** Returns the MAC address of the currently connected printer, if known. */
  getConnectedMac(): string | null {
    return this.connectedMac;
  }

  /** Requests required Android Bluetooth permissions (Android 12+ and Android <= 11). */
  async requestPermissions(): Promise<boolean> {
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

  async isBluetoothEnabled(): Promise<boolean> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return false;
    return mod.isBluetoothEnabled();
  }

  async getPairedDevices(): Promise<BluetoothDevice[]> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return [];
    return mod.getPairedDevices();
  }

  /** Runs active Bluetooth Classic discovery to find nearby unpaired printers. */
  async discoverDevices(durationMs = 5000): Promise<BluetoothDevice[]> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return [];
    return mod.discoverDevices(durationMs);
  }

  async openBluetoothSettings(): Promise<boolean> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return false;
    return mod.openBluetoothSettings();
  }

  async isConnected(): Promise<boolean> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return false;
    const ok = await mod.isConnected();
    if (!ok) this.connectedMac = null;
    return ok;
  }

  /** Connects to a Bluetooth printer by MAC address (with concurrency guard). */
  async connect(mac: string): Promise<boolean> {
    const mod = assertNativeModule(this.nativeOverride);

    if (this.inFlightConnect) {
      await this.inFlightConnect;
    }

    const task = (async () => {
      try {
        const ok = await mod.connect(mac);
        this.connectedMac = ok ? mac : null;
        return ok;
      } catch {
        this.connectedMac = null;
        return false;
      }
    })();

    this.inFlightConnect = task;
    try {
      return await task;
    } finally {
      this.inFlightConnect = null;
    }
  }

  async disconnect(): Promise<void> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return;
    try {
      await mod.disconnect();
    } finally {
      this.connectedMac = null;
    }
  }

  /**
   * Heuristic to pick a paired thermal printer automatically on first launch
   * (matches common names like MTP-II, PT-210, POS-58, BlueTooth Printer, Xprinter, Elgin, etc.).
   */
  guessThermalPrinter(devices: BluetoothDevice[]): BluetoothDevice | null {
    if (devices.length === 0) return null;
    if (devices.length === 1) return devices[0];
    for (const d of devices) {
      const lower = d.name.toLowerCase();
      if (THERMAL_NAME_KEYWORDS.some((kw) => lower.includes(kw))) {
        return d;
      }
    }
    return null;
  }

  /**
   * Encodes a Base64 PNG/JPEG/WebP image into ready-to-print 1-bit ESC/POS bytes
   * natively in Kotlin (with transparent margin crop, full-width alignment canvas,
   * Floyd-Steinberg dithering, and in-memory LRU cache).
   */
  async encodeImageBase64(
    imageBase64: string,
    options: ImageEncodeOptions = {},
  ): Promise<Uint8Array> {
    const mod = assertNativeModule(this.nativeOverride);
    const paper = options.paper ?? '58mm';
    const paperWidthPx = PAPER_SPECS[paper].widthPx;
    const maxWidthPx = options.maxWidthPx ?? paperWidthPx;
    const align = options.align ?? 'center';
    const dithering = options.dithering ?? true;
    const cropTransparent = options.cropTransparent ?? true;
    const contrastBoost = options.contrastBoost ?? 1.15;
    const protocol = options.protocol ?? 'gs_v_0';
    const stripHeightPx =
      options.stripHeightPx ?? SPEED_PRESETS[options.speed ?? 'turbo'].stripHeightPx;

    const encodedBase64 = await mod.encodeImageBase64ToEscPos(
      imageBase64,
      maxWidthPx,
      paperWidthPx,
      align,
      dithering,
      cropTransparent,
      contrastBoost,
      protocol,
      stripHeightPx,
    );
    return base64ToBytes(encodedBase64);
  }

  /**
   * Encodes a bundled Android drawable resource (e.g. `res/drawable-nodpi/my_logo.png`)
   * into ready-to-print 1-bit ESC/POS bytes (cached in native memory).
   */
  async encodeDrawable(
    drawableName: string,
    options: ImageEncodeOptions = {},
  ): Promise<Uint8Array> {
    const mod = assertNativeModule(this.nativeOverride);
    const paper = options.paper ?? '58mm';
    const paperWidthPx = PAPER_SPECS[paper].widthPx;
    const maxWidthPx = options.maxWidthPx ?? paperWidthPx;
    const align = options.align ?? 'center';
    const dithering = options.dithering ?? true;
    const cropTransparent = options.cropTransparent ?? true;
    const contrastBoost = options.contrastBoost ?? 1.15;
    const protocol = options.protocol ?? 'gs_v_0';
    const stripHeightPx =
      options.stripHeightPx ?? SPEED_PRESETS[options.speed ?? 'turbo'].stripHeightPx;

    const encodedBase64 = await mod.encodeDrawableToEscPos(
      drawableName,
      maxWidthPx,
      paperWidthPx,
      align,
      dithering,
      cropTransparent,
      contrastBoost,
      protocol,
      stripHeightPx,
    );
    return base64ToBytes(encodedBase64);
  }

  /** Clears the native in-memory encoded image cache. */
  async clearImageCache(): Promise<void> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return;
    await mod.clearImageCache();
  }

  /**
   * Writes raw ESC/POS bytes to the Bluetooth printer without injecting stray newlines.
   * When `autoReconnectMac` is provided, automatically reconnects and retries once if
   * the printer socket dropped due to standby.
   */
  async writeRawBytes(
    bytes: Uint8Array,
    options: WriteOptions = {},
  ): Promise<boolean> {
    if (bytes.length === 0) return true;
    const mod = assertNativeModule(this.nativeOverride);

    const speedOpt = options.speed ?? 'turbo';
    const { chunkSize, delayMs } =
      typeof speedOpt === 'string' ? SPEED_PRESETS[speedOpt] : speedOpt;

    let connected = await this.isConnected();
    if (!connected && options.autoReconnectMac) {
      connected = await this.connect(options.autoReconnectMac);
    }
    if (!connected) return false;

    const payload = bytesToBase64(bytes);
    const ok = await mod.writeRawBase64(payload, chunkSize, delayMs);
    if (ok) return true;

    if (options.autoReconnectMac) {
      const reconnected = await this.connect(options.autoReconnectMac);
      if (!reconnected) return false;
      return mod.writeRawBase64(payload, chunkSize, delayMs);
    }

    return false;
  }

  /** Convenience helper: prints an EscPosBuilder instance directly. */
  async printBuilder(
    builder: EscPosBuilder,
    options: WriteOptions = {},
  ): Promise<boolean> {
    return this.writeRawBytes(builder.build(), options);
  }

  /** Convenience helper: encodes and prints a Base64 image with optional feed lines. */
  async printImageBase64(
    imageBase64: string,
    options: ImageEncodeOptions & WriteOptions & { feedLines?: number } = {},
  ): Promise<boolean> {
    const rasterBytes = await this.encodeImageBase64(imageBase64, options);
    const job = new EscPosBuilder({ paper: options.paper ?? '58mm' })
      .init()
      .raw(rasterBytes)
      .feed(options.feedLines ?? 3)
      .build();

    return this.writeRawBytes(job, options);
  }
}

/** Default singleton instance for plug-and-play usage. */
export const KukaPrinter = new KukaPrinterClient();

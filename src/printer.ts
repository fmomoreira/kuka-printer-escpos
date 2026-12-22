import { NativeModules, Platform } from 'react-native';
import { base64ToBytes, bytesToBase64 } from './base64';
import { EscPosBuilder } from './builder';
import { guessThermalPrinter as matchThermalPrinter } from './deviceMatcher';
import { KukaPrinterError } from './errors';
import { requestBluetoothPermissions } from './permissions';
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

/** Default ceiling for a single `writeRawBytes` payload (2 MiB). */
export const DEFAULT_MAX_WRITE_BYTES = 2 * 1024 * 1024;
/** Default ceiling for an image Base64 string passed to `encodeImageBase64` (10 MB). */
export const DEFAULT_MAX_IMAGE_BASE64_CHARS = 10 * 1024 * 1024;

const MAC_ADDRESS = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;

export interface ConnectOptions {
  /** Reconnect even when the client is already connected to this MAC. */
  force?: boolean;
}

export interface PrinterClientOptions {
  /** Maximum ESC/POS payload accepted by `writeRawBytes`. Default: 2 MiB. */
  maxWriteBytes?: number;
  /** Maximum Base64 string length accepted by `encodeImageBase64`. Default: 10 MB. */
  maxImageBase64Chars?: number;
}

interface ImageParams {
  paperWidthPx: number;
  maxWidthPx: number;
  align: string;
  dithering: boolean;
  cropTransparent: boolean;
  contrastBoost: number;
  protocol: string;
  stripHeightPx: number;
}

function getNativeModule(override?: NativeKukaEscPos): NativeKukaEscPos | undefined {
  if (override) return override;
  return NativeModules?.KukaEscPos as NativeKukaEscPos | undefined;
}

function assertAndroid(): void {
  if (Platform.OS !== 'android') {
    throw new KukaPrinterError(
      'PLATFORM_UNSUPPORTED',
      '[@kuka-printer/escpos] Native ESC/POS operations are only supported on Android.',
    );
  }
}

function assertNativeModule(override?: NativeKukaEscPos): NativeKukaEscPos {
  assertAndroid();
  const mod = getNativeModule(override);
  if (!mod) {
    throw new Error(
      '[@kuka-printer/escpos] Native Android module "KukaEscPos" is not linked. ' +
        'Make sure you are running a native Android build (Expo Dev Client / prebuild / RN CLI), not Expo Go.',
    );
  }
  return mod;
}

function normalizeMac(mac: string): string {
  const normalized = mac.trim().toUpperCase();
  if (!MAC_ADDRESS.test(normalized)) {
    throw new KukaPrinterError(
      'INVALID_MAC',
      `Invalid Bluetooth MAC address: ${mac}`,
    );
  }
  return normalized;
}

function resolveLimit(value: number | undefined, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) {
    throw new KukaPrinterError(
      'INVALID_INPUT',
      `${label} must be a finite, non-negative number.`,
    );
  }
  return Math.floor(value);
}

/**
 * High-level Bluetooth Classic SPP & ESC/POS printer controller.
 * Print jobs and connect attempts each run through their own FIFO promise chain.
 */
export class KukaPrinterClient {
  private readonly nativeOverride?: NativeKukaEscPos;
  private readonly maxWriteBytes: number;
  private readonly maxImageBase64Chars: number;
  private connectChain: Promise<void> = Promise.resolve();
  private printChain: Promise<void> = Promise.resolve();
  private connectedMac: string | null = null;

  constructor(nativeOverride?: NativeKukaEscPos, options?: PrinterClientOptions) {
    this.nativeOverride = nativeOverride;
    this.maxWriteBytes = resolveLimit(
      options?.maxWriteBytes,
      DEFAULT_MAX_WRITE_BYTES,
      'maxWriteBytes',
    );
    this.maxImageBase64Chars = resolveLimit(
      options?.maxImageBase64Chars,
      DEFAULT_MAX_IMAGE_BASE64_CHARS,
      'maxImageBase64Chars',
    );
  }

  /** Returns true when the native Android module is linked and available. */
  isAvailable(): boolean {
    if (Platform.OS !== 'android') return false;
    if (this.nativeOverride) return true;
    return Boolean(getNativeModule());
  }

  /** Returns the MAC address of the currently connected printer, if known. */
  getConnectedMac(): string | null {
    return this.connectedMac;
  }

  /** Requests required Android Bluetooth permissions (Android 12+ and Android <= 11). */
  async requestPermissions(): Promise<boolean> {
    return requestBluetoothPermissions();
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

  /**
   * Connects to a Bluetooth printer by MAC address.
   * Concurrent callers are serialized. An invalid MAC throws `INVALID_MAC`.
   * When already connected to the same address, the native connect is skipped
   * unless `force` is set.
   */
  async connect(mac: string, options?: ConnectOptions): Promise<boolean> {
    const normalized = normalizeMac(mac);
    assertAndroid();
    return this.enqueue(this.connectChain, (next) => {
      this.connectChain = next;
    }, () => this.connectNow(normalized, options?.force === true));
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
    return matchThermalPrinter(devices);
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
    assertAndroid();
    this.assertMaxImage(imageBase64);
    return this.encodeImageBase64Now(imageBase64, options);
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
    const params = this.imageParams(options);
    let encodedBase64: string;
    try {
      encodedBase64 = await mod.encodeDrawableToEscPos(
        drawableName,
        params.maxWidthPx,
        params.paperWidthPx,
        params.align,
        params.dithering,
        params.cropTransparent,
        params.contrastBoost,
        params.protocol,
        params.stripHeightPx,
      );
    } catch (cause) {
      throw new KukaPrinterError(
        'IMAGE_ENCODE_ERROR',
        'Failed to encode the drawable into ESC/POS bytes.',
        { cause },
      );
    }
    return this.decodeNativeImage(encodedBase64);
  }

  /** Clears the native in-memory encoded image cache. */
  async clearImageCache(): Promise<void> {
    const mod = getNativeModule(this.nativeOverride);
    if (!mod) return;
    await mod.clearImageCache();
  }

  /**
   * Writes raw ESC/POS bytes to the Bluetooth printer without injecting stray newlines.
   * Calls are FIFO-queued so concurrent jobs cannot interleave chunks.
   * When `autoReconnectMac` is provided, automatically reconnects and retries once if
   * the printer socket dropped due to standby.
   */
  async writeRawBytes(bytes: Uint8Array, options: WriteOptions = {}): Promise<boolean> {
    if (bytes.length === 0) return true;
    assertAndroid();
    this.assertMaxWrite(bytes.length);
    return this.enqueue(this.printChain, (next) => {
      this.printChain = next;
    }, () => this.writeRawBytesNow(bytes, options));
  }

  /** Convenience helper: prints an EscPosBuilder instance directly. */
  async printBuilder(builder: EscPosBuilder, options: WriteOptions = {}): Promise<boolean> {
    return this.writeRawBytes(builder.build(), options);
  }

  /** Convenience helper: encodes and prints a Base64 image with optional feed lines. */
  async printImageBase64(
    imageBase64: string,
    options: ImageEncodeOptions & WriteOptions & { feedLines?: number } = {},
  ): Promise<boolean> {
    assertAndroid();
    this.assertMaxImage(imageBase64);
    return this.enqueue(this.printChain, (next) => {
      this.printChain = next;
    }, async () => {
      const rasterBytes = await this.encodeImageBase64Now(imageBase64, options);
      const job = new EscPosBuilder({ paper: options.paper ?? '58mm' })
        .init()
        .raw(rasterBytes)
        .feed(options.feedLines ?? 3)
        .build();
      return this.writeRawBytesNow(job, options);
    });
  }

  private enqueue<T>(
    previous: Promise<void>,
    adopt: (settled: Promise<void>) => void,
    job: () => Promise<T>,
  ): Promise<T> {
    const run = previous.then(job, job);
    adopt(
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  private async connectNow(mac: string, force: boolean): Promise<boolean> {
    const mod = assertNativeModule(this.nativeOverride);
    if (!force && this.connectedMac === mac) {
      try {
        if (await mod.isConnected()) return true;
      } catch {
        // Cached session is stale; fall through and reconnect.
      }
      this.connectedMac = null;
    }

    try {
      const ok = await mod.connect(mac);
      this.connectedMac = ok ? mac : null;
      return Boolean(ok);
    } catch {
      this.connectedMac = null;
      return false;
    }
  }

  private async writeRawBytesNow(bytes: Uint8Array, options: WriteOptions): Promise<boolean> {
    if (bytes.length === 0) return true;
    this.assertMaxWrite(bytes.length);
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
      // A failed write must open a fresh socket even if the cached MAC still looks connected.
      const reconnected = await this.connect(options.autoReconnectMac, { force: true });
      if (!reconnected) return false;
      return mod.writeRawBase64(payload, chunkSize, delayMs);
    }

    return false;
  }

  private imageParams(options: ImageEncodeOptions): ImageParams {
    const paper = options.paper ?? '58mm';
    const paperWidthPx = PAPER_SPECS[paper].widthPx;
    return {
      paperWidthPx,
      maxWidthPx: options.maxWidthPx ?? paperWidthPx,
      align: options.align ?? 'center',
      dithering: options.dithering ?? true,
      cropTransparent: options.cropTransparent ?? true,
      contrastBoost: options.contrastBoost ?? 1.15,
      protocol: options.protocol ?? 'gs_v_0',
      stripHeightPx:
        options.stripHeightPx ?? SPEED_PRESETS[options.speed ?? 'turbo'].stripHeightPx,
    };
  }

  private async encodeImageBase64Now(
    imageBase64: string,
    options: ImageEncodeOptions,
  ): Promise<Uint8Array> {
    this.assertMaxImage(imageBase64);
    const mod = assertNativeModule(this.nativeOverride);
    const params = this.imageParams(options);
    let encodedBase64: string;
    try {
      encodedBase64 = await mod.encodeImageBase64ToEscPos(
        imageBase64,
        params.maxWidthPx,
        params.paperWidthPx,
        params.align,
        params.dithering,
        params.cropTransparent,
        params.contrastBoost,
        params.protocol,
        params.stripHeightPx,
      );
    } catch (cause) {
      throw new KukaPrinterError(
        'IMAGE_ENCODE_ERROR',
        'Failed to encode the image into ESC/POS bytes.',
        { cause },
      );
    }
    return this.decodeNativeImage(encodedBase64);
  }

  private decodeNativeImage(encodedBase64: string): Uint8Array {
    try {
      return base64ToBytes(encodedBase64, { maxDecodedBytes: this.maxWriteBytes });
    } catch (cause) {
      throw new KukaPrinterError(
        'IMAGE_ENCODE_ERROR',
        'Native image encoder returned malformed Base64.',
        { cause },
      );
    }
  }

  private assertMaxWrite(byteLength: number): void {
    if (byteLength > this.maxWriteBytes) {
      throw new KukaPrinterError(
        'INVALID_INPUT',
        `ESC/POS payload is ${byteLength} bytes, which exceeds the maximum of ${this.maxWriteBytes} bytes.`,
      );
    }
  }

  private assertMaxImage(imageBase64: string): void {
    if (imageBase64.length > this.maxImageBase64Chars) {
      throw new KukaPrinterError(
        'INVALID_INPUT',
        `Image Base64 is ${imageBase64.length} characters, which exceeds the maximum of ${this.maxImageBase64Chars}.`,
      );
    }
  }
}

/** Default singleton instance for plug-and-play usage. */
export const KukaPrinter = new KukaPrinterClient();

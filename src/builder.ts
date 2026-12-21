import {
  bytesToBase64,
  encodeLatin1,
  formatColumns,
  wrapText,
} from './encoding';
import {
  PAPER_SPECS,
  type ColumnsOptions,
  type EscPosBuilderOptions,
  type PaperSize,
  type QrCodeOptions,
  type QrCorrection,
  type TextAlign,
} from './types';

const ESC = 0x1b;
const GS = 0x1d;
const FS = 0x1c;
const LF = 0x0a;

const QR_EC_MAP: Record<QrCorrection, number> = {
  L: 48,
  M: 49,
  Q: 50,
  H: 51,
};

/**
 * Fluent ESC/POS byte stream builder for 58mm (32 cols) and 80mm (48 cols) thermal printers.
 *
 * Pure TypeScript — works in React Native, Expo, and Node/Vitest with zero runtime dependencies.
 */
export class EscPosBuilder {
  private readonly buf: number[] = [];
  readonly paper: PaperSize;
  readonly cols: number;
  readonly removeAccents: boolean;
  readonly codePage: number;

  constructor(options: EscPosBuilderOptions = {}) {
    this.paper = options.paper ?? '58mm';
    this.cols = options.cols ?? PAPER_SPECS[this.paper].cols;
    this.removeAccents = options.removeAccents ?? false;
    this.codePage = options.codePage ?? 16; // WPC1252 / Latin-1
  }

  /** Initializes printer (ESC @), cancels Chinese mode (FS .), and sets Latin-1 code page. */
  init(): this {
    this.buf.push(ESC, 0x40, FS, 0x2e);
    if (!this.removeAccents) {
      this.buf.push(ESC, 0x74, this.codePage & 0xff);
    }
    return this;
  }

  /** Appends raw pre-encoded ESC/POS bytes (e.g. cached raster logo from KukaPrinter.encodeImageBase64). */
  raw(bytes: Uint8Array | number[] | null | undefined): this {
    if (!bytes || bytes.length === 0) return this;
    for (let i = 0; i < bytes.length; i += 1) {
      this.buf.push(bytes[i] & 0xff);
    }
    return this;
  }

  /** Sets horizontal text alignment (ESC a n). */
  align(mode: TextAlign): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    this.buf.push(ESC, 0x61, n);
    return this;
  }

  /** Toggles bold/emphasized text (ESC E n). */
  bold(on: boolean): this {
    this.buf.push(ESC, 0x45, on ? 1 : 0);
    return this;
  }

  /** Toggles underline (ESC - n). */
  underline(mode: 0 | 1 | 2 | boolean): this {
    const n = typeof mode === 'boolean' ? (mode ? 1 : 0) : mode;
    this.buf.push(ESC, 0x2d, n);
    return this;
  }

  /** Toggles white-on-black reverse printing (GS B n). */
  invert(on: boolean): this {
    this.buf.push(GS, 0x42, on ? 1 : 0);
    return this;
  }

  /** Sets character width/height multipliers (1..4 each) via GS ! n. */
  size(widthMult: 1 | 2 | 3 | 4, heightMult: 1 | 2 | 3 | 4): this {
    const n = ((widthMult - 1) << 4) | (heightMult - 1);
    this.buf.push(GS, 0x21, n);
    return this;
  }

  /** Resets alignment (left), bold, underline, invert, and character size (1x1). */
  resetStyle(): this {
    return this.align('left')
      .bold(false)
      .underline(false)
      .invert(false)
      .size(1, 1);
  }

  /** Writes a single line of text followed by LF. */
  line(text = ''): this {
    if (text.length > 0) {
      this.buf.push(...encodeLatin1(text, this.removeAccents));
    }
    this.buf.push(LF);
    return this;
  }

  /** Word-wraps a paragraph cleanly to fit the paper width (32 or 48 cols). */
  text(paragraph: string): this {
    const rawLines = paragraph.split('\n');
    for (const rawLine of rawLines) {
      if (!rawLine.trim()) {
        this.buf.push(LF);
        continue;
      }
      const wrapped = wrapText(rawLine, this.cols);
      for (const l of wrapped) {
        this.line(l);
      }
    }
    return this;
  }

  /** Prints a 2-column row with left text and right-aligned value (ideal for receipts). */
  columns(left: string, right: string, options?: ColumnsOptions): this {
    this.align('left');
    if (options?.bold) this.bold(true);
    if (options?.heightMult === 2) this.size(1, 2);
    this.line(formatColumns(left, right, this.cols));
    if (options?.heightMult === 2) this.size(1, 1);
    if (options?.bold) this.bold(false);
    return this;
  }

  /** Prints a full-width horizontal rule (default '-'). */
  hr(ch = '-'): this {
    const char = ch.length > 0 ? ch[0] : '-';
    return this.resetStyle().line(char.repeat(this.cols));
  }

  /** Prints a native ESC/POS QR Code using GS ( k (~35 bytes, instant printing). */
  qrcode(data: string, options: QrCodeOptions = {}): this {
    const encoded = encodeLatin1(data, false);
    if (encoded.length === 0) return this;

    const moduleSize = Math.max(1, Math.min(8, Math.round(options.size ?? 5)));
    const ecByte = QR_EC_MAP[options.correction ?? 'M'];
    const storeLen = encoded.length + 3;
    const pL = storeLen & 0xff;
    const pH = (storeLen >> 8) & 0xff;

    this.align(options.align ?? 'center');
    // Select QR model 2
    this.buf.push(GS, 0x28, 0x6b, 4, 0, 49, 65, 50, 0);
    // Set module size
    this.buf.push(GS, 0x28, 0x6b, 3, 0, 49, 67, moduleSize);
    // Set error correction level
    this.buf.push(GS, 0x28, 0x6b, 3, 0, 49, 69, ecByte);
    // Store QR data
    this.buf.push(GS, 0x28, 0x6b, pL, pH, 49, 80, 48, ...encoded);
    // Print stored QR symbol
    this.buf.push(GS, 0x28, 0x6b, 3, 0, 49, 81, 48);
    this.buf.push(LF);
    return this;
  }

  /** Prints a native CODE128 barcode (GS k 73). */
  barcode(
    value: string,
    options: { height?: number; width?: number; showText?: boolean; align?: TextAlign } = {},
  ): this {
    const encoded = encodeLatin1(value, true);
    if (encoded.length === 0) return this;
    const height = Math.max(16, Math.min(255, Math.round(options.height ?? 64)));
    const width = Math.max(2, Math.min(6, Math.round(options.width ?? 2)));
    const hriPos = options.showText === false ? 0 : 2; // 2 = below barcode

    this.align(options.align ?? 'center');
    this.buf.push(GS, 0x68, height); // GS h
    this.buf.push(GS, 0x77, width); // GS w
    this.buf.push(GS, 0x48, hriPos); // GS H
    // CODE128 Subset B prefix: {B (0x7B, 0x42)
    const payload = [0x7b, 0x42, ...encoded];
    this.buf.push(GS, 0x6b, 73, payload.length & 0xff, ...payload);
    this.buf.push(LF);
    return this;
  }

  /** Feeds paper by N lines (ESC d n). */
  feed(lines = 3): this {
    const n = Math.max(0, Math.min(255, Math.round(lines)));
    if (n > 0) {
      this.buf.push(ESC, 0x64, n);
    }
    return this;
  }

  /** Sends paper cut command (for printers with an automatic cutter). */
  cut(partial = false): this {
    this.buf.push(GS, 0x56, partial ? 1 : 0);
    return this;
  }

  /** Beeps the printer buzzer (ESC B n t). */
  beep(times = 1, duration = 2): this {
    const n = Math.max(1, Math.min(9, Math.round(times)));
    const t = Math.max(1, Math.min(9, Math.round(duration)));
    this.buf.push(ESC, 0x42, n, t);
    return this;
  }

  /** Triggers cash drawer kick pulse on pin 2 or pin 5 (ESC p m t1 t2). */
  openCashDrawer(pin: 2 | 5 = 2): this {
    this.buf.push(ESC, 0x70, pin === 5 ? 1 : 0, 25, 250);
    return this;
  }

  /** Returns the compiled ESC/POS byte buffer. */
  build(): Uint8Array {
    return new Uint8Array(this.buf);
  }

  /** Returns the compiled ESC/POS byte buffer encoded as Base64. */
  toBase64(): string {
    return bytesToBase64(this.build());
  }
}

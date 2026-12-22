import { bytesToBase64 } from './base64';
import { encodeText, encodeUtf8 } from './codepages';
import { KukaPrinterError } from './errors';
import { formatColumns, wrapText } from './textLayout';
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

/** GS ( k store length, including the 3-byte function header, must stay within this. */
export const QR_MAX_STORE_BYTES = 7089;
/** pL pH is an unsigned 16-bit length. */
export const QR_MAX_LENGTH_FIELD = 65535;
/** CODE128 GS k 73 length byte, including the `{B` subset prefix. */
export const CODE128_MAX_PAYLOAD_BYTES = 255;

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
  private widthMult = 1;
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

  /** Columns that fit on the paper at the current character width. */
  private effectiveCols(): number {
    const mult = this.widthMult >= 1 ? this.widthMult : 1;
    return Math.max(1, Math.floor(this.cols / mult));
  }

  private push(bytes: ArrayLike<number>): void {
    for (let i = 0; i < bytes.length; i += 1) {
      this.buf.push(bytes[i] & 0xff);
    }
  }

  private writeEncodedText(text: string): void {
    this.push(
      encodeText(text, {
        codePage: this.codePage,
        removeAccents: this.removeAccents,
      }),
    );
  }

  /** Initializes printer (ESC @), cancels Chinese mode (FS .), and sets the selected code page. */
  init(): this {
    // ESC @ returns the printer font to 1x1, so wrapping must follow that width.
    this.widthMult = 1;
    this.buf.push(ESC, 0x40, FS, 0x2e);
    if (!this.removeAccents) {
      this.buf.push(ESC, 0x74, this.codePage & 0xff);
    }
    return this;
  }

  /** Appends raw pre-encoded ESC/POS bytes (e.g. cached raster logo from KukaPrinter.encodeImageBase64). */
  raw(bytes: Uint8Array | number[] | null | undefined): this {
    if (!bytes || bytes.length === 0) return this;
    this.push(bytes);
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
    this.widthMult = widthMult;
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
      this.writeEncodedText(text);
    }
    this.buf.push(LF);
    return this;
  }

  /** Word-wraps a paragraph to the effective column count at the current character width. */
  text(paragraph: string): this {
    const width = this.effectiveCols();
    const rawLines = paragraph.split('\n');
    for (const rawLine of rawLines) {
      if (!rawLine.trim()) {
        this.buf.push(LF);
        continue;
      }
      const wrapped = wrapText(rawLine, width);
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
    this.line(formatColumns(left, right, this.effectiveCols()));
    if (options?.heightMult === 2) this.size(1, 1);
    if (options?.bold) this.bold(false);
    return this;
  }

  /**
   * Prints a full-width horizontal rule (default '-').
   * Style is reset to 1x1 first, then the rule uses the effective column count
   * so a magnified width cannot overflow the paper.
   */
  hr(ch = '-'): this {
    const char = ch.length > 0 ? ch[0] : '-';
    this.resetStyle();
    return this.line(char.repeat(this.effectiveCols()));
  }

  /**
   * Prints a native ESC/POS QR Code using GS ( k.
   * The payload is raw UTF-8 (newlines, Pix BR Code, and vCards stay intact).
   */
  qrcode(data: string, options: QrCodeOptions = {}): this {
    if (data.length === 0) return this;
    if (data.length > QR_MAX_STORE_BYTES - 3) {
      throw qrTooLong(data.length);
    }

    const encoded = encodeUtf8(data);
    if (encoded.length === 0) return this;

    const storeLen = encoded.length + 3;
    if (storeLen > QR_MAX_STORE_BYTES || storeLen > QR_MAX_LENGTH_FIELD) {
      throw qrTooLong(encoded.length);
    }

    const moduleSize = Math.max(1, Math.min(8, Math.round(options.size ?? 5)));
    const ecByte = QR_EC_MAP[options.correction ?? 'M'];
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
    this.buf.push(GS, 0x28, 0x6b, pL, pH, 49, 80, 48);
    this.push(encoded);
    // Print stored QR symbol
    this.buf.push(GS, 0x28, 0x6b, 3, 0, 49, 81, 48);
    this.buf.push(LF);
    return this;
  }

  /**
   * Prints a native CODE128 barcode (GS k 73), subset B.
   * `{` is escaped as `{{`. Non-printable bytes outside 0x20..0x7E are stripped.
   * Payloads longer than 255 bytes (including the `{B` prefix) throw instead of
   * wrapping the length with `& 0xff`.
   */
  barcode(
    value: string,
    options: { height?: number; width?: number; showText?: boolean; align?: TextAlign } = {},
  ): this {
    const payload: number[] = [0x7b, 0x42];
    for (const ch of value) {
      const code = ch.codePointAt(0) ?? 0;
      if (code < 0x20 || code > 0x7e) continue;
      payload.push(code);
      if (code === 0x7b) payload.push(0x7b);
      if (payload.length > CODE128_MAX_PAYLOAD_BYTES) {
        throw new KukaPrinterError(
          'INVALID_INPUT',
          `CODE128 barcode payload exceeds ${CODE128_MAX_PAYLOAD_BYTES} bytes (including the {B prefix).`,
        );
      }
    }
    if (payload.length <= 2) return this;

    const height = Math.max(16, Math.min(255, Math.round(options.height ?? 64)));
    const width = Math.max(2, Math.min(6, Math.round(options.width ?? 2)));
    const hriPos = options.showText === false ? 0 : 2; // 2 = below barcode

    this.align(options.align ?? 'center');
    this.buf.push(GS, 0x68, height); // GS h
    this.buf.push(GS, 0x77, width); // GS w
    this.buf.push(GS, 0x48, hriPos); // GS H
    this.buf.push(GS, 0x6b, 73, payload.length);
    this.push(payload);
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

function qrTooLong(byteLength: number): KukaPrinterError {
  const maxData = QR_MAX_STORE_BYTES - 3;
  return new KukaPrinterError(
    'INVALID_INPUT',
    `QR payload is ${byteLength} bytes; the maximum is ${maxData} data bytes (${QR_MAX_STORE_BYTES} including the 3-byte store header, and ${QR_MAX_LENGTH_FIELD} for the 16-bit length).`,
  );
}

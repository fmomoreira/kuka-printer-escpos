export type PaperSize = '58mm' | '80mm';

export type TextAlign = 'left' | 'center' | 'right';

export type ImageProtocol = 'gs_v_0' | 'esc_star';

export type PrintSpeed = 'turbo' | 'normal' | 'safe';

export type QrCorrection = 'L' | 'M' | 'Q' | 'H';

export interface SpeedTuning {
  chunkSize: number;
  delayMs: number;
  stripHeightPx: number;
}

export interface BluetoothDevice {
  name: string;
  mac: string;
  bonded: boolean;
}

export interface PaperSpec {
  widthPx: number;
  cols: number;
}

export const PAPER_SPECS: Record<PaperSize, PaperSpec> = {
  '58mm': { widthPx: 384, cols: 32 },
  '80mm': { widthPx: 576, cols: 48 },
};

export const SPEED_PRESETS: Record<PrintSpeed, SpeedTuning> = {
  turbo: { chunkSize: 1024, delayMs: 2, stripHeightPx: 128 },
  normal: { chunkSize: 512, delayMs: 6, stripHeightPx: 64 },
  safe: { chunkSize: 256, delayMs: 15, stripHeightPx: 32 },
};

export interface EscPosBuilderOptions {
  /** Paper width preset ('58mm' = 32 cols / 384px, '80mm' = 48 cols / 576px). Default: '58mm'. */
  paper?: PaperSize;
  /** Override characters per line (default derived from paper). */
  cols?: number;
  /** When true, strips accents to pure 7-bit ASCII (useful for printers without CP1252). Default: false. */
  removeAccents?: boolean;
  /** ESC/POS codepage ID sent with ESC t n (default: 16 = WPC1252 / Latin-1). */
  codePage?: number;
}

export interface ImageEncodeOptions {
  /** Target printed width of the image itself (auto-clamped & snapped to multiple of 8). Defaults to paper width. */
  maxWidthPx?: number;
  /** Paper size used to build the full-width alignment canvas. Default: '58mm'. */
  paper?: PaperSize;
  /** Alignment baked directly into the full-width thermal canvas. Default: 'center'. */
  align?: TextAlign;
  /** Apply Floyd-Steinberg 1-bit dithering (best for photos & colorful logos). Default: true. */
  dithering?: boolean;
  /** Auto-crop transparent margins around PNG logos before resizing. Default: true. */
  cropTransparent?: boolean;
  /** Contrast multiplier before binarization (0.5..2.5). Default: 1.15. */
  contrastBoost?: number;
  /** ESC/POS graphic command ('gs_v_0' standard raster or 'esc_star' 24-dot fallback). Default: 'gs_v_0'. */
  protocol?: ImageProtocol;
  /** Speed preset or explicit strip height for GS v 0 vertical slicing. Default: 'turbo'. */
  speed?: PrintSpeed;
  /** Explicit strip height override for GS v 0 (16..255). */
  stripHeightPx?: number;
}

export interface WriteOptions {
  /** Speed preset ('turbo' | 'normal' | 'safe') or custom chunk/delay tuning. Default: 'turbo'. */
  speed?: PrintSpeed | Pick<SpeedTuning, 'chunkSize' | 'delayMs'>;
  /**
   * Optional MAC address of the default printer. If the socket dropped (e.g. printer slept),
   * KukaPrinter automatically reconnects once and retries sending the payload.
   */
  autoReconnectMac?: string;
}

export interface QrCodeOptions {
  /** Module size 1..8 (default: 5). */
  size?: number;
  /** Error correction level ('L' | 'M' | 'Q' | 'H'). Default: 'M'. */
  correction?: QrCorrection;
  /** Alignment on paper. Default: 'center'. */
  align?: TextAlign;
}

export interface ColumnsOptions {
  bold?: boolean;
  heightMult?: 1 | 2;
}

export {
  CODE128_MAX_PAYLOAD_BYTES,
  EscPosBuilder,
  QR_MAX_LENGTH_FIELD,
  QR_MAX_STORE_BYTES,
} from './builder';
export { guessThermalPrinter, THERMAL_NAME_KEYWORDS } from './deviceMatcher';
export {
  base64ToBytes,
  bytesToBase64,
  CODE_PAGE_CP1252,
  CODE_PAGE_CP850,
  CODE_PAGE_CP860,
  encodeLatin1,
  encodeText,
  encodeUtf8,
  formatColumns,
  sanitizeEscPosText,
  wrapText,
} from './encoding';
export type { Base64DecodeOptions, EncodeTextOptions } from './encoding';
export { KukaPrinterError } from './errors';
export type { KukaPrinterErrorCode, KukaPrinterErrorOptions } from './errors';
export { requestBluetoothPermissions } from './permissions';
export {
  DEFAULT_MAX_IMAGE_BASE64_CHARS,
  DEFAULT_MAX_WRITE_BYTES,
  KukaPrinter,
  KukaPrinterClient,
} from './printer';
export type { ConnectOptions, NativeKukaEscPos, PrinterClientOptions } from './printer';
export {
  PAPER_SPECS,
  SPEED_PRESETS,
  type BluetoothDevice,
  type ColumnsOptions,
  type EscPosBuilderOptions,
  type ImageEncodeOptions,
  type ImageProtocol,
  type PaperSize,
  type PaperSpec,
  type PrintSpeed,
  type QrCodeOptions,
  type QrCorrection,
  type SpeedTuning,
  type TextAlign,
  type WriteOptions,
} from './types';

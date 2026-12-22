/**
 * Compatibility facade. Layout, Base64, and code pages live in their own modules;
 * these names stay importable from `src/encoding.ts`.
 */
export { base64ToBytes, bytesToBase64 } from './base64';
export type { Base64DecodeOptions } from './base64';
export {
  CODE_PAGE_CP1252,
  CODE_PAGE_CP850,
  CODE_PAGE_CP860,
  encodeLatin1,
  encodeText,
  encodeUtf8,
  sanitizeEscPosText,
} from './codepages';
export type { EncodeTextOptions } from './codepages';
export { formatColumns, wrapText } from './textLayout';

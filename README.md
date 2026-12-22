# @kuka-printer/escpos

**English** | [Português (Brasil)](./README.pt-BR.md)

[![npm version](https://img.shields.io/npm/v/@kuka-printer/escpos.svg)](https://www.npmjs.com/package/@kuka-printer/escpos)
[![license](https://img.shields.io/npm/l/@kuka-printer/escpos.svg)](./LICENSE)
[![platform](https://img.shields.io/badge/platform-Android%20(React%20Native%20%2F%20Expo)-3DDC84.svg)](https://github.com/fmomoreira/kuka-printer-escpos)

> **Dedicated in life to my father, the great Kuka.**

Bluetooth Classic SPP thermal printing for **58mm and 80mm** ESC/POS printers in **React Native** and **Expo**. The native stack is Android **API 24+**, and the Kotlin core under `com.kukaprinter.escpos.core` has no React Native dependency, so the same printer engine can be reused outside a React Native bridge.

---

## Why this project exists

My father, **Kuka**, has always been a source of inspiration and an example of many good things in my life. I believe we should **honor the people we love while they are still with us** — this project exists to keep his name on something useful, open, and lasting.

Printing **sharp, fast images and logos** on market-standard **58mm Bluetooth thermal printers** in React Native was a real, stubborn problem. After solving it in production, I chose to **share the work with the community** instead of keeping it closed.

May this project stay **open-source forever**, attract more contributors, and help young developers build useful tools for shops, bars, restaurants, events, and public service.

---

## What it does

- **58mm / 80mm ESC/POS receipts** with a fluent TypeScript `EscPosBuilder` (columns, wrapping, QR, CODE128, cut, beep, cash drawer).
- **Bluetooth Classic SPP/RFCOMM** in Kotlin, with chunked writes and an insecure RFCOMM fallback for portable printers (`MTP-II`, `PT-210`, `POS-58`, `RPP02N`, `Xprinter`, `Elgin`, `Goojprt`, and similar).
- **Native image printing** from Base64 PNG/JPEG/WebP or an Android drawable: transparent-margin crop, full-width alignment canvas (`384 px` on 58mm / `576 px` on 80mm), Floyd-Steinberg dithering, `GS v 0` or `ESC * 33`, and a 4 MiB LRU cache.
- **Expo Config Plugin** and React Native autolinking for Android Bluetooth permissions.
- **Pure Kotlin core** (`com.kukaprinter.escpos.core.*`) behind a thin React Native adapter, covered by JUnit and Vitest.

This package talks **Bluetooth Classic**. It does not run in the generic **Expo Go** app. Use an Expo Dev Client, `expo prebuild`, EAS Build, or a bare React Native Android build.

---

## Compatibility

| Surface | Support |
| --- | --- |
| Android | API **24–35+** (`minSdkVersion` 24, `compileSdkVersion` / `targetSdkVersion` 35 in `android/build.gradle`) |
| Transport | Bluetooth Classic **SPP / RFCOMM** |
| Paper | **58mm** (32 columns, 384 px) and **80mm** (48 columns, 576 px) |
| React Native | Peer dependency `react-native >= 0.73.0`, `react >= 18.0.0` |
| Expo | Config plugin via `@expo/config-plugins >= 8.0.0` (optional peer). Requires a native Android binary, not Expo Go |
| iOS | No native module (`react-native.config.js` sets `ios: null`). `isAvailable()` returns `false`. Native operations throw `KukaPrinterError` with code `PLATFORM_UNSUPPORTED`. `requestPermissions()` / `requestBluetoothPermissions()` return `false` |
| Kotlin / Java | Library bytecode target **JVM 17** |

---

## Installation

```bash
npm install @kuka-printer/escpos
```

### Expo (managed workflow with prebuild / Dev Client / EAS)

Add the config plugin to `app.json` or `app.config.js`. The plugin writes Android Bluetooth permissions into the host `AndroidManifest.xml`:

```json
{
  "expo": {
    "plugins": ["@kuka-printer/escpos"]
  }
}
```

Optional plugin form:

```json
{
  "expo": {
    "plugins": [
      [
        "@kuka-printer/escpos",
        { "includeLegacyLocationPermission": true }
      ]
    ]
  }
}
```

`includeLegacyLocationPermission` defaults to `true`. When the plugin itself adds `ACCESS_FINE_LOCATION`, that entry is capped at API 30. An existing host `ACCESS_FINE_LOCATION` declaration is left unchanged.

Then generate the native Android project and run a development build:

```bash
npx expo prebuild --platform android
npx expo run:android
```

### Bare React Native

Autolinking picks up `react-native.config.js`, compiles the Kotlin module, and merges the library manifest. Then:

```bash
npx react-native run-android
```

The published package includes `android/src/main` (Kotlin sources and the library manifest). JUnit sources under `android/src/test` are not shipped.

---

## Permissions

The library manifest declares:

| Android version | Manifest permissions |
| --- | --- |
| Android 12+ (API 31+) | `BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN` with `android:usesPermissionFlags="neverForLocation"` |
| Android 11 and below (API ≤ 30) | `BLUETOOTH` and `BLUETOOTH_ADMIN`, both with `android:maxSdkVersion="30"` |

`ACCESS_FINE_LOCATION` is **not** declared in the library manifest. A library `maxSdkVersion="30"` on that permission would merge into the host app and can hide GPS on Android 12+ or fail the manifest merger.

The Expo plugin adds `ACCESS_FINE_LOCATION` on the **host** manifest for legacy discovery, capped at API 30, **only when the host app has not already declared it**. If the host already declares `ACCESS_FINE_LOCATION` (for maps or GPS), the plugin preserves that entry and does not stamp `maxSdkVersion`.

At runtime, `requestBluetoothPermissions()` (also exposed as `KukaPrinter.requestPermissions()`):

- On API 31+, requests `BLUETOOTH_CONNECT` and `BLUETOOTH_SCAN`.
- On API 30 and below, requests `ACCESS_FINE_LOCATION` (needed for Classic discovery on legacy Android).
- Returns `false` on non-Android platforms, when the user denies, or when the request throws.

Bare React Native apps that scan on Android 11 and below should declare `ACCESS_FINE_LOCATION` themselves if they need discovery.

---

## Quick start

```ts
import {
  EscPosBuilder,
  KukaPrinter,
  guessThermalPrinter,
  requestBluetoothPermissions,
} from '@kuka-printer/escpos';

const granted = await requestBluetoothPermissions();
if (!granted) {
  throw new Error('Bluetooth permission was not granted');
}

const bonded = await KukaPrinter.getPairedDevices();
const printer = guessThermalPrinter(bonded) ?? bonded[0];
if (!printer) {
  throw new Error('No bonded Bluetooth printer found');
}

await KukaPrinter.connect(printer.mac);

const receipt = new EscPosBuilder({ paper: '58mm', removeAccents: false })
  .init()
  .align('center')
  .bold(true)
  .line('KUKA PRINTER')
  .resetStyle()
  .hr('-')
  .columns('2x Coffee', 'R$ 12,00')
  .columns('TOTAL', 'R$ 12,00', { bold: true, heightMult: 2 })
  .qrcode('PEDIDO-2026-0001', { size: 5 })
  .feed(4);

await KukaPrinter.printBuilder(receipt, {
  speed: 'turbo',
  autoReconnectMac: printer.mac,
});

await KukaPrinter.printImageBase64(logoBase64, {
  paper: '58mm',
  align: 'center',
  dithering: true,
  speed: 'turbo',
  autoReconnectMac: printer.mac,
});
```

`getPairedDevices()` returns the bonded Classic device list.

---

## API reference

### `KukaPrinterClient`

Default singleton: `KukaPrinter`.

```ts
const client = new KukaPrinterClient(nativeOverride?, {
  maxWriteBytes: 2 * 1024 * 1024,          // DEFAULT_MAX_WRITE_BYTES
  maxImageBase64Chars: 10 * 1024 * 1024,   // DEFAULT_MAX_IMAGE_BASE64_CHARS
});
```

- `maxWriteBytes` caps a single `writeRawBytes` payload. Default **2 MiB**.
- `maxImageBase64Chars` caps the Base64 string passed to `encodeImageBase64` / `printImageBase64`. Default **10 MB** of characters.
- Both limits must be finite and `>= 0`. Invalid values throw `INVALID_INPUT`.
- **Print jobs** (`writeRawBytes`, `printBuilder`, `printImageBase64`) share one FIFO promise chain so concurrent jobs cannot interleave chunks.
- **Connect attempts** share a separate FIFO chain.

| Method | Behavior |
| --- | --- |
| `isAvailable()` | `true` only on Android when the native module (or a test override) is present |
| `getConnectedMac()` | Last successfully connected MAC, or `null` |
| `requestPermissions()` | Same as `requestBluetoothPermissions()` |
| `isBluetoothEnabled()` | `false` when the native module is missing |
| `getPairedDevices()` | Bonded Classic devices `{ name, mac, bonded }`. Empty array if the module is missing |
| `discoverDevices(durationMs = 5000)` | Active Classic discovery. Native core clamps duration to **2000–15000 ms**. Empty array if the module is missing |
| `openBluetoothSettings()` | Opens Android Bluetooth settings |
| `isConnected()` | Live socket state. Clears the cached MAC when disconnected |
| `connect(mac, { force? })` | Uppercases and validates `AA:BB:CC:DD:EE:FF`. Invalid MAC throws `INVALID_MAC`. Returns `false` on failure. Skips a native reconnect when already connected to the same MAC unless `force: true` |
| `disconnect()` | Closes the socket and clears the cached MAC |
| `guessThermalPrinter(devices)` | Same heuristic as the exported `guessThermalPrinter` |
| `encodeImageBase64(imageBase64, options?)` | Native raster encode. Throws `IMAGE_ENCODE_ERROR` or `INVALID_INPUT` |
| `encodeDrawable(drawableName, options?)` | Encodes `res/drawable*` resource names matching `^[a-z0-9_]+$` |
| `clearImageCache()` | Clears the native 4 MiB LRU image cache |
| `writeRawBytes(bytes, options?)` | Chunked SPP write. Empty payload returns `true`. Oversized payload throws `INVALID_INPUT`. Returns `false` if the printer is not connected or the write fails |
| `printBuilder(builder, options?)` | `writeRawBytes(builder.build(), options)` |
| `printImageBase64(imageBase64, options?)` | Encodes, wraps with `init()` + raster + `feed(feedLines ?? 3)`, then writes. Uses the print FIFO |

`WriteOptions`:

- `speed`: `'turbo' \| 'normal' \| 'safe'`, or `{ chunkSize, delayMs }`. Default `'turbo'`.
- `autoReconnectMac`: if the socket dropped, reconnect once and retry the write. A failed write forces a fresh socket.

If the native module is missing on Android, mutating methods throw a plain `Error` explaining that a native build is required (not Expo Go).

### `EscPosBuilder`

Pure TypeScript. Defaults: `paper: '58mm'`, `cols` from the paper preset, `removeAccents: false`, `codePage: 16` (CP1252).

Paper presets (`PAPER_SPECS`):

| `paper` | Columns | Raster width |
| --- | --- | --- |
| `'58mm'` | 32 | 384 px |
| `'80mm'` | 48 | 576 px |

`size(widthMult, heightMult)` accepts `1..4`. Wrapping, `columns()`, and `hr()` use `floor(cols / widthMult)` so double-width text cannot overflow the paper. `init()` sends `ESC @`, cancels Chinese mode (`FS .`), selects the code page unless `removeAccents` is set, and resets the tracked width to 1.

| Method | Notes |
| --- | --- |
| `init()` | Initialize printer and code page |
| `raw(bytes)` | Append prebuilt ESC/POS bytes (for example a cached logo) |
| `align('left' \| 'center' \| 'right')` | `ESC a n` |
| `bold(on)` | `ESC E n` |
| `underline(0 \| 1 \| 2 \| boolean)` | `ESC - n` |
| `invert(on)` | `GS B n` |
| `size(widthMult, heightMult)` | `GS ! n` |
| `resetStyle()` | Left, bold off, underline off, invert off, 1×1 |
| `line(text?)` | Encoded text plus LF |
| `text(paragraph)` | Word-wrap to the current effective column count |
| `columns(left, right, { bold?, heightMult? })` | Left label, right-aligned value. `heightMult` may be `1` or `2` |
| `hr(ch = '-')` | Resets style to 1×1, then prints a full-width rule |
| `qrcode(data, { size?, correction?, align? })` | Native `GS ( k`. Payload is **UTF-8** (newlines, Pix BR Code, vCards stay intact). Module size `1..8` (default 5). Correction `'L' \| 'M' \| 'Q' \| 'H'` (default `'M'`). Empty data is a no-op. Data longer than `QR_MAX_STORE_BYTES - 3` (**7086** bytes) throws `INVALID_INPUT`. Store length including the 3-byte header must stay `<= 7089` and `<= 65535` |
| `barcode(value, { height?, width?, showText?, align? })` | CODE128 subset B (`GS k 73`). `{` is escaped as `{{`. Bytes outside `0x20..0x7E` are stripped. Height `16..255` (default 64), width `2..6` (default 2), HRI below unless `showText: false`. Payload including the `{B` prefix is capped at `CODE128_MAX_PAYLOAD_BYTES` (**255**); longer values throw `INVALID_INPUT` |
| `feed(lines = 3)` | `ESC d n`, clamped to `0..255` |
| `cut(partial = false)` | `GS V` full or partial cut |
| `beep(times = 1, duration = 2)` | `ESC B n t`, each argument clamped to `1..9` |
| `openCashDrawer(pin = 2)` | `ESC p`, pin `2` or `5` |
| `build()` | `Uint8Array` of the compiled stream |
| `toBase64()` | Base64 of `build()` |

#### Code pages and text encoding

`encodeText` / builder text (except QR) use a single-byte ESC/POS page:

| Constant | `ESC t n` | Page |
| --- | --- | --- |
| `CODE_PAGE_CP1252` | 16 (builder default) | Windows-1252 |
| `CODE_PAGE_CP850` | 2 | Multilingual Latin 1 |
| `CODE_PAGE_CP860` | 3 | DOS Portuguese |

Unknown page ids fall back to CP1252. Unmapped characters are dropped. Tab becomes two spaces. Bytes below `0x20` are never emitted, so receipt text cannot inject ESC/POS commands.

`removeAccents: true` folds Latin accents to 7-bit ASCII and ignores `codePage`. QR payloads always use `encodeUtf8`, which preserves every code point.

Also exported: `sanitizeEscPosText`, `encodeLatin1`, `encodeUtf8`, `wrapText`, `formatColumns`, `bytesToBase64`, `base64ToBytes`.

### Image printing

`ImageEncodeOptions` defaults:

| Option | Default |
| --- | --- |
| `paper` | `'58mm'` |
| `maxWidthPx` | paper width (`384` or `576`) |
| `align` | `'center'` |
| `dithering` | `true` (Floyd-Steinberg) |
| `cropTransparent` | `true` |
| `contrastBoost` | `1.15` (native core clamps `0.5..2.5`) |
| `protocol` | `'gs_v_0'` (`'esc_star'` is the 24-dot fallback) |
| `speed` | `'turbo'` (selects `stripHeightPx` unless overridden) |
| `stripHeightPx` | from the speed preset; native core clamps `16..255` |

`SPEED_PRESETS`:

| Preset | `chunkSize` | `delayMs` | `stripHeightPx` |
| --- | --- | --- | --- |
| `turbo` | 1024 | 2 | 128 |
| `normal` | 512 | 6 | 64 |
| `safe` | 256 | 15 | 32 |

Native write clamping (Kotlin `InputValidators`): chunk size `64..4096`, delay `0..200 ms`. Discovery duration `2000..15000 ms`. Image decode is capped at 2,000,000 pixels before dithering. The encoded-image LRU cache is **4 MiB**.

Drawable example (file in `android/app/src/main/res/drawable-nodpi/meu_logo.png`):

```ts
const logoBytes = await KukaPrinter.encodeDrawable('meu_logo', {
  paper: '58mm',
  maxWidthPx: 224,
  align: 'center',
});
```

### Errors

`KukaPrinterError` extends `Error` with a stable `code` and optional `cause` (stored explicitly for Hermes).

| Code | Typical JavaScript trigger |
| --- | --- |
| `PLATFORM_UNSUPPORTED` | Native print/connect/encode on a non-Android platform |
| `INVALID_MAC` | `connect()` MAC is not `AA:BB:CC:DD:EE:FF` |
| `INVALID_INPUT` | Payload/Base64 over the client limit, invalid limit option, oversized QR or CODE128, malformed Base64 in `base64ToBytes` |
| `IMAGE_ENCODE_ERROR` | Native image/drawable encode failed, or the native encoder returned malformed Base64 |
| `PERMISSION_DENIED` | Declared for permission failures. `connect()` currently catches native failures and returns `false` |
| `CONNECT_FAILED` | Declared for connection failures. `connect()` currently returns `false` instead of throwing |
| `WRITE_FAILED` | Declared for write failures. `writeRawBytes()` currently returns `false` instead of throwing |
| `BLUETOOTH_OFF` | Declared for a disabled adapter. Check `isBluetoothEnabled()` before connecting |

Always branch on `error instanceof KukaPrinterError` and `error.code`. Boolean `false` from `connect` / `writeRawBytes` / `printBuilder` is a failed I/O result, not a thrown error.

### Other exports

- `guessThermalPrinter(devices)` — if exactly one device is bonded, return it; otherwise the first name matching `THERMAL_NAME_KEYWORDS` (`printer`, `mtp`, `pt-210`, `pos-58`, `xprinter`, `elgin`, `goojprt`, …). Returns `null` when nothing matches.
- `THERMAL_NAME_KEYWORDS`
- `PAPER_SPECS`, `SPEED_PRESETS`
- Types: `BluetoothDevice`, `PaperSize`, `TextAlign`, `ImageProtocol`, `PrintSpeed`, `QrCorrection`, `ImageEncodeOptions`, `WriteOptions`, `ConnectOptions`, `PrinterClientOptions`, `EscPosBuilderOptions`, `ColumnsOptions`, `QrCodeOptions`, `SpeedTuning`, `PaperSpec`

---

## Architecture

```
React Native / Expo app
        │
        ▼
TypeScript API  (KukaPrinterClient, EscPosBuilder, permissions)
        │
        ▼
KukaEscPosModule          thin React Native adapter
        │
        ▼
com.kukaprinter.escpos.core.*     React Native-free Kotlin
        ├── SPP transport, discovery, permission rules
        ├── pure-Kotlin Base64 (API 24+; no java.util.Base64)
        ├── ESC/POS raster (GS v 0 / ESC * 33), dithering, LRU cache
        └── Android Bluetooth + BitmapFactory adapters
```

- `KukaEscPosEngine` is the reusable facade. `KukaPrinterRuntime` wires Android Bluetooth and the bitmap pipeline.
- Bluetooth I/O and image encoding use separate executors so a stalled connect cannot block dithering.
- Tests: **Vitest** for TypeScript (`npm test`) and **JUnit 4** for the pure-JVM Kotlin core (`android/src/test/java/com/kukaprinter/escpos/core`). CI runs both on `ubuntu-latest` without an emulator.

---

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| `Native Android module "KukaEscPos" is not linked` | You are in Expo Go or a JS-only bundler. Build a Dev Client / prebuild / RN CLI Android binary |
| `isAvailable()` is `false` on iOS | Expected. Guard with `Platform.OS === 'android'` |
| `connect()` returns `false` | Confirm the printer is bonded, powered, in range, and that Android 12+ `BLUETOOTH_CONNECT` was granted |
| Printer missing from `getPairedDevices()` | Pair in system settings (common PINs `0000` / `1234`) or call `discoverDevices(5000)` / `openBluetoothSettings()` |
| Image does not print with `gs_v_0` | Retry with `protocol: 'esc_star'` |
| Image tears or drops on a slow printer | Use `speed: 'normal'` or `speed: 'safe'` |
| Accented text prints as symbols | Set `codePage` to `CODE_PAGE_CP860` or `CODE_PAGE_CP850`, or `removeAccents: true` |
| Discovery finds nothing on Android 12+ | Grant `BLUETOOTH_SCAN`. The library sets `neverForLocation`; some OEMs still require Location services to be on |
| Discovery finds nothing on Android 11- | Grant `ACCESS_FINE_LOCATION` and enable Location |
| Host GPS broke after adding the plugin | Confirm the host `ACCESS_FINE_LOCATION` entry was preserved (the plugin does not cap an existing declaration) |

### Physical printer checklist

1. Pair the printer in Android Bluetooth settings before the first in-app connect.
2. Print a short `EscPosBuilder` receipt before a logo, to confirm SPP writes.
3. Keep the first logo at `maxWidthPx` ≤ paper width and `align: 'center'`.
4. If the printer sleeps between jobs, pass `autoReconnectMac`.
5. Test both 58mm (`384 px`) and 80mm (`576 px`) if you ship both paper sizes.
6. After changing image options, call `clearImageCache()` if you need to bypass the LRU.

---

## Example app & Demo APK

A complete Expo / React Native example app using **`@kuka-printer/escpos`** straight from npm (zero custom Kotlin) is available in [`example/`](./example):

- **Download ready-to-install Android APK:** [GitHub Releases (`demo-v1.1.0-rc.1`)](https://github.com/fmomoreira/kuka-printer-escpos/releases/tag/demo-v1.1.0-rc.1)
- Supports **58mm & 80mm** switching, Bluetooth discovery & auto-reconnect, text printing, **Gallery** photos, and **Camera** photos.

```bash
cd example
npm install
npx expo prebuild --platform android
npx expo run:android
```

---

## Contributing

This project is open-source and meant to grow with the community. See [CONTRIBUTING.md](./CONTRIBUTING.md) for issues and pull requests.

Local checks:

```bash
npm ci
npm run typecheck
npm test
npm run build
npm pack --dry-run
```

---

## License

[MIT](./LICENSE) — free for personal, commercial, and educational use. Dedicated to **Kuka**.

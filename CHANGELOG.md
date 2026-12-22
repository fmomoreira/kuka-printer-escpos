# Changelog

All notable changes to `@kuka-printer/escpos` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-22

### Added

- React Native-free Kotlin printer core under `com.kukaprinter.escpos.core.*`, with `KukaEscPosEngine` as the reusable facade and `KukaEscPosModule` as a thin bridge adapter.
- Pure-Kotlin RFC 4648 Base64 codec so image and write payloads work on Android API 24/25, where `java.util.Base64` is unavailable.
- FIFO promise queues on `KukaPrinterClient` so concurrent print jobs and connect attempts cannot interleave.
- ESC/POS code page constants `CODE_PAGE_CP1252` (16), `CODE_PAGE_CP850` (2), and `CODE_PAGE_CP860` (3), plus UTF-8 QR payloads that keep newlines, Pix BR Code, and vCards intact.
- JUnit 4 coverage for the pure-JVM Kotlin core and Vitest coverage for the TypeScript client, builder, code pages, and Expo plugin.
- GitHub Actions job `kotlin-core-tests` that compiles the pure-JVM core with Kotlin 2.0.21 on Temurin JDK 17 and runs the JUnit suite on `ubuntu-latest` without an emulator.
- Brazilian Portuguese documentation in `README.pt-BR.md`, with a language switcher on both READMEs.

### Changed

- `EscPosBuilder` tracks character width so wrapping, columns, and horizontal rules respect `widthMult`, and `init()` resets that width after `ESC @`.
- CODE128 encoding uses subset B, escapes `{` as `{{`, strips non-printable bytes, and throws `INVALID_INPUT` when the payload (including the `{B` prefix) exceeds 255 bytes.
- QR encoding rejects payloads larger than the `GS ( k` store limit instead of overflowing the length fields.
- Expo config plugin preserves an existing host `ACCESS_FINE_LOCATION` declaration and only adds a legacy API 30 cap when the plugin itself inserts the permission.
- Android 12+ `BLUETOOTH_SCAN` is declared with `neverForLocation`. The library manifest no longer stamps `ACCESS_FINE_LOCATION`.
- React Native autolinking sets `ios: null`. JavaScript native calls on iOS report `isAvailable() === false` and throw `PLATFORM_UNSUPPORTED`.
- npm `files` ships `android/src/main` only, so JUnit sources under `android/src/test` stay out of the published tarball.
- CI workflow uses least-privilege `permissions: contents: read`.
- English `README.md` is the primary npm/GitHub document and matches the current public API, defaults, error codes, and Android requirements.

### Fixed

- Character width is restored when the printer is initialized, so later wrapping uses the 1× paper column count.
- Image and write Base64 no longer depend on `android.util.Base64` newline behavior or API 26+ `java.util.Base64`.
- Concurrent `writeRawBytes` / `printBuilder` / `printImageBase64` calls are serialized.
- Host apps that already declare `ACCESS_FINE_LOCATION` for GPS keep that permission on Android 12+.

### Security

- Client-side ceilings for write payloads (`maxWriteBytes`, default 2 MiB) and image Base64 length (`maxImageBase64Chars`, default 10 MB).
- Native validators clamp paper width, strip height, contrast, discovery duration, chunk size, and decoded Base64 size.
- Receipt text encoding never emits bytes below `0x20`, so user text cannot inject ESC/POS commands.

## 1.0.0

- Initial public release of `@kuka-printer/escpos`.
- Native Android Kotlin Bluetooth Classic SPP/RFCOMM transport with zero stray newline injection and insecure RFCOMM fallback.
- Active Bluetooth Classic discovery (`discoverDevices`) for pairing new printers directly from the app.
- Native `BitmapFactory` Base64 & Android drawable rasterization with transparent margin auto-crop, full-width white canvas alignment (`384px` for 58mm / `576px` for 80mm), Floyd-Steinberg 1-bit dithering, and LRU caching.
- Support for both `GS v 0` (raster bit-image) and `ESC * 33` (24-dot double-density bit-image) protocols.
- Fluent TypeScript `EscPosBuilder` with 2-column rows, word wrap, accents (`CP1252` + ASCII fallback), native QR Code (`GS ( k`), CODE128 barcode, paper cut, buzzer beep, and cash drawer kick.
- Expo Config Plugin for automatic Android 12+ and legacy Bluetooth permissions.

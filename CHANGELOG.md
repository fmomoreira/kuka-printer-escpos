# Changelog

## 1.0.0

- Initial public release of `@kuka-printer/escpos`.
- Native Android Kotlin Bluetooth Classic SPP/RFCOMM transport with zero stray newline injection and insecure RFCOMM fallback.
- Active Bluetooth Classic discovery (`discoverDevices`) for pairing new printers directly from the app.
- Native `BitmapFactory` Base64 & Android drawable rasterization with transparent margin auto-crop, full-width white canvas alignment (`384px` for 58mm / `576px` for 80mm), Floyd-Steinberg 1-bit dithering, and LRU caching.
- Support for both `GS v 0` (raster bit-image) and `ESC * 33` (24-dot double-density bit-image) protocols.
- Fluent TypeScript `EscPosBuilder` with 2-column rows, word wrap, accents (`CP1252` + ASCII fallback), native QR Code (`GS ( k`), CODE128 barcode, paper cut, buzzer beep, and cash drawer kick.
- Expo Config Plugin for automatic Android 12+ and legacy Bluetooth permissions.

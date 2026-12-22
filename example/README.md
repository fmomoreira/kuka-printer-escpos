# Kuka Printer Demo (`example/`)

Complete React Native / Expo example app using **`@kuka-printer/escpos`** straight from npm — zero custom native code.

## Download ready-to-install Android APK

Want to test your 58mm or 80mm Bluetooth thermal printer right now without building?

- **Download APK (Android arm64-v8a):** [GitHub Releases — `demo-v1.1.0-rc.1`](https://github.com/fmomoreira/kuka-printer-escpos/releases/tag/demo-v1.1.0-rc.1)

## Features demonstrated

- Switch between **58mm** (`32 cols` / `384 px`) and **80mm** (`48 cols` / `576 px`) paper rolls
- Bluetooth pairing list, active Classic discovery (`discoverDevices`), auto-reconnect, and quick test receipt
- Print formatted text (alignment, bold, 2x size, accents / ASCII fallback)
- Pick a photo from the **Gallery** or take a photo with the **Camera** and print it (`GS v 0` or `ESC * 33`, Floyd-Steinberg dithering, configurable width & alignment)
- Print **Text + Photo together** in a single ESC/POS job

## Run locally

```bash
cd example
npm install
npx expo prebuild --platform android
npx expo run:android
```

To build a standalone release APK locally:

```bash
cd example/android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

The APK will be generated at `example/android/app/build/outputs/apk/release/app-release.apk`.

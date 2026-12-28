# Maverick Android test artifacts

## Current build — 0.4.1

- **File:** `TADV-0.4.1-debug.apk`
- **Display name:** Maverick
- **Application ID:** `com.tadv.worldsim`
- **Version:** `0.4.1` (`versionCode 5`)
- **Build type:** debug-signed APK for physical-device testing
- **Size:** 4,981,034 bytes (approximately 4.75 MiB)
- **SHA-256:** `9f6a883eb4bd83a720419983d23218af31bae07d4a4f95f1299b4d12b0459904`
- **Source commit:** `795d8c3` (fixes SoL protagonist AI Polish and cast autocomplete Physical Profile schemas, required-for-female BWH handling, and `makeSolEntity` profile/appearance persistence across Harborlight, Aoi Hill, and Custom SoL; includes all `0.4.0` SoL Stages 1–7 and audit fixes)
- **Verification:** `npm run typecheck`, 29 test files / 170 tests, Vite production build, Capacitor 7 sync, Gradle `assembleDebug`, `aapt`, `zipalign`, and `apksigner` (v1 + v2) passing
- **Minimum Android:** 6.0 (API 23)
- **Target Android:** API 35
- **Web runtime:** production Vite assets synchronized through Capacitor 7

The legacy `TADV-0.4.0-debug.apk` and checksum were removed from the working tree to keep the repo tidy (still available in git history). This `0.4.1` APK uses the same local debug keystore on this machine as `0.4.0`; if upgrading from an older debug build signed on another machine, export saves and uninstall the old app first if Android reports a signature mismatch. Physical-phone testing of this `0.4.1` APK has not been run yet.

See [`docs/ANDROID_TESTING.md`](../../docs/ANDROID_TESTING.md) for phone installation, ADB installation, update warnings, rebuilding, troubleshooting, and the suggested smoke test.

These APKs are not Play Store or production-signed releases. Verify downloads against the adjacent `.sha256` files when needed.

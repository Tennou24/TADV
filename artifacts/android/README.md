# Maverick Android test artifacts

## Current build — 0.4.0

- **File:** `TADV-0.4.0-debug.apk`
- **Display name:** Maverick
- **Application ID:** `com.tadv.worldsim`
- **Version:** `0.4.0` (`versionCode 4`)
- **Build type:** debug-signed APK for physical-device testing
- **Size:** 4,980,492 bytes (approximately 4.75 MiB)
- **SHA-256:** `e13eac093cd3482224064e3e899c614c21f8bdcdda58f9229f7424539d3c472c`
- **Source commit:** `737a510` (includes Slice of Life Stages 1–7 including opt-in explicit sex / ERP commands, SoL World Builder autocomplete, Aoi Hill template, audit batches 1–3, and all 5 deferred fixes)
- **Verification:** `npm run typecheck`, 29 test files / 169 tests, Vite production build, Capacitor 7 sync, Gradle `assembleDebug`, `aapt`, `zipalign`, and `apksigner` (v1 + v2) passing
- **Minimum Android:** 6.0 (API 23)
- **Target Android:** API 35
- **Web runtime:** production Vite assets synchronized through Capacitor 7

The legacy `TADV-0.3.0-debug.apk` and checksum were removed from the working tree to keep the repo tidy (still available in git history). This `0.4.0` APK was built with a new local debug keystore on this machine — export saves and uninstall any older debug build signed on another machine before installing if Android reports a signature mismatch. Physical-phone testing of this `0.4.0` APK has not been run yet.

See [`docs/ANDROID_TESTING.md`](../../docs/ANDROID_TESTING.md) for phone installation, ADB installation, update warnings, rebuilding, troubleshooting, and the suggested smoke test.

These APKs are not Play Store or production-signed releases. Verify downloads against the adjacent `.sha256` files when needed.

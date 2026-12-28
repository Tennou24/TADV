# Maverick Android test artifacts

## Current build — 0.3.0

- **File:** `TADV-0.3.0-debug.apk`
- **Display name:** Maverick
- **Application ID:** `com.tadv.worldsim`
- **Version:** `0.3.0` (`versionCode 3`)
- **Build type:** debug-signed APK for physical-device testing
- **Size:** 4,998,193 bytes (approximately 4.77 MiB)
- **SHA-256:** `ad404016f5519f5ee5b0605b196207983cc082dcdf6298f7c04132c7d9e05974`
- **Source commit:** `70a9dbd` (includes pre-release audit fixes, RPG-only `BattleStage` lock-in, complete H10 custom-world restart snapshot, and MP/starting difficulty balance)
- **Verification:** `npm run typecheck`, 19 test files / 104 tests, Vite production build, Capacitor 7 sync, and Gradle `assembleDebug` passing
- **Minimum Android:** 6.0 (API 23)
- **Target Android:** API 35
- **Web runtime:** production Vite assets synchronized through Capacitor 7

The legacy `TADV-0.2.0-debug.apk` and checksum were removed from the working tree to keep the repo tidy (still available in git history). This rebuilt `0.3.0` APK has not yet been phone-tested.

See [`docs/ANDROID_TESTING.md`](../../docs/ANDROID_TESTING.md) for phone installation, ADB installation, update warnings, rebuilding, troubleshooting, and the suggested smoke test.

These APKs are not Play Store or production-signed releases. Verify downloads against the adjacent `.sha256` files when needed.

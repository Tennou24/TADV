# Maverick Android test artifacts

## Current build — 0.3.0

- **File:** `TADV-0.3.0-debug.apk`
- **Display name:** Maverick
- **Application ID:** `com.tadv.worldsim`
- **Version:** `0.3.0` (`versionCode 3`)
- **Build type:** debug-signed APK for physical-device testing
- **Size:** 4,730,754 bytes (approximately 4.51 MiB)
- **SHA-256:** `b27ca6270681dcfecd7c37056bbf170b205039b167658de74c0674b0c648b776`
- **Verification:** v1/v2 signatures, ZIP alignment, launcher metadata, and bundled production web assets checked
- **Minimum Android:** 6.0 (API 23)
- **Target Android:** API 35
- **Web runtime:** production Vite assets synchronized through Capacitor 7

The previous `TADV-0.2.0-debug.apk` and its checksum are retained as a legacy test build. The `0.2.0` APK received limited physical-phone narrator testing; the `0.3.0` APK has been built and statically verified but has not yet been phone-tested.

See [`docs/ANDROID_TESTING.md`](../../docs/ANDROID_TESTING.md) for phone installation, ADB installation, update warnings, rebuilding, troubleshooting, and the suggested smoke test.

These APKs are not Play Store or production-signed releases. Verify downloads against the adjacent `.sha256` files when needed.

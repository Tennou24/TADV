# Android phone testing

## Install the test APK

Download **`artifacts/android/TADV-0.2.0-debug.apk`** from the repository onto an Android phone, then open the downloaded file.

If Android blocks the installation:

1. Open the prompt's **Settings** action.
2. Allow **Install unknown apps** for the browser or file manager used to open the APK.
3. Return to the installer and tap **Install**.
4. Open **TADV**.

The app requires **Android 6.0 (API 23) or newer**. Its package ID is `com.tadv.worldsim`.

Alternatively, with USB debugging and Android Platform Tools enabled:

```sh
adb install -r artifacts/android/TADV-0.2.0-debug.apk
```

## Test-build limitations

- This is a **debug-signed test build**, not a Play Store or production-signed release.
- Android may display an unknown-source or Play Protect prompt while installing it.
- Offline play works without an account or API key. Narrator features still require an OpenAI-compatible API profile and network access.
- Use test API credentials rather than a sensitive production key in a debug build.
- If Android reports a conflicting signature, another TADV build was signed with a different key. Export saves from the old installation first if possible; uninstalling it clears that installation's local campaigns and preferences.

## Suggested smoke test

1. Complete first-launch setup using a custom campaign and hero name.
2. Send a roleplay message in both Terse and Narrative modes. Narrative mode can fall back to offline play when no narrator is configured.
3. Open Hero, Party, Bag, Journal, World, and Settings; check text clipping and touch targets.
4. Travel, speak to an NPC, use an item, and complete a combat encounter with dice rolls.
5. Test the Android back button in the main screen, panels, dialogs, and campaign manager.
6. Close and reopen the app; verify that the campaign, preferences, and latest turn persist.
7. Check reduced motion and all three story text sizes.
8. If using a narrator, verify API requests and network-failure recovery on the phone's connection.

When reporting an issue, include the phone model, Android version, steps to reproduce, and a screenshot or screen recording where useful.

## Rebuild locally

Requirements: Node.js, npm, **JDK 21**, and an Android SDK with **Platform 35** and **Build Tools 35.0.0**. Capacitor 7.6's native Android sources require Java 21.

```sh
npm ci
npm run cap:sync
cd android
```

On Windows:

```powershell
.\gradlew.bat assembleDebug
```

On macOS or Linux:

```sh
./gradlew assembleDebug
```

The generated APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. The native `android/` project is committed, so `cap:add:android` is only needed if that directory is absent.

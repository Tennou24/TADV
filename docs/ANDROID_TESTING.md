# Android phone testing

## Install the test APK

Download **`artifacts/android/TADV-0.4.1-debug.apk`** from the repository onto an Android phone, then open the downloaded file. Its SHA-256 checksum is provided in the adjacent `.sha256` file.

If Android blocks the installation:

1. Open the prompt's **Settings** action.
2. Allow **Install unknown apps** for the browser or file manager used to open the APK.
3. Return to the installer and tap **Install**.
4. Open **Maverick**.

The app requires **Android 6.0 (API 23) or newer**. Its package ID remains `com.tadv.worldsim` so updates can preserve the existing app data when signed with the same key.

Alternatively, with USB debugging and Android Platform Tools enabled:

```sh
adb install -r artifacts/android/TADV-0.4.1-debug.apk
```

## Test-build limitations

- This is a **debug-signed test build**, not a Play Store or production-signed release.
- Android may display an unknown-source or Play Protect prompt while installing it.
- Offline play works without an account or API key. Narrator features still require an OpenAI-compatible API profile and network access.
- Use test API credentials rather than a sensitive production key in a debug build.
- If Android reports a conflicting signature, another TADV build was signed with a different key. Export saves from the old installation first if possible; uninstalling it clears that installation's local campaigns and preferences.

## Narrator troubleshooting

### Test Connection works, but RP lines never reach the provider

Check for these symptoms:

- In `0.2.0`, the composer says **Offline · saved locally** instead of showing a green dot and model name. In `0.3.0`, a missing narrator instead produces a visible **Connect AI Narrator** prompt.
- Your own line appears in the story, but no narrator response follows.
- The provider logs the connection test but no `main_rp` roleplay requests.

This is usually a **Main-profile routing issue, not an Android networking failure**. Test Connection calls the profile currently selected in the Narrator settings directly. Normal RP uses the profile assigned to **Main RP**. If that active profile is incomplete or is a different profile, `0.2.0` silently saves the line offline and returns before making an HTTP request; `0.3.0` makes the missing-narrator state visible. Version `0.3.0` also validates the RP envelope during Test Connection instead of accepting every HTTP 2xx response.

To resolve it:

1. Open **Settings → Narrator** and select the exact profile that passed Test Connection.
2. Tap **Set Main ★** if that button is present.
3. If **Use Main Profile for All Tasks** is disabled, also assign that profile to **Main RP** under **Task Router**.
4. Return to the composer and confirm that it shows a **green dot and the model name**.
5. Send another line. **Settings → Usage** should contain a new `main_rp` request entry.

Reinstalling the APK is not necessary for this configuration fix. A successful hosted-provider connection test also confirms that Capacitor native HTTP can reach that provider from the phone, although it does not prove that the model's full RP response will pass JSON validation.

## Suggested smoke test

1. Launch into **Your Worlds**, then create a custom world through all three World Creation Studio stages. Confirm draft recovery after leaving and resuming the studio.
2. Send a Narrative RP message with a configured Main narrator. Without a configured narrator, confirm that the **Connect AI Narrator** prompt is visible and opens the correct settings.
3. Open Hero, Party, Bag, Journal, World, and Settings; check text clipping and touch targets.
4. Travel, speak to an NPC, use an item, and complete a combat encounter with dice rolls.
5. Test the Android back button on the landing page, in the studio, on the main screen, and in panels and dialogs.
6. Close and reopen the app; verify that the world, protagonist, preferences, drafts, and latest turn persist.
7. Check reduced motion and all three story text sizes.
8. If using a narrator, verify Fetch Models, RP requests, and network-failure recovery on the phone's connection. Optionally test NovelAI generation with separate test credentials.

When reporting an issue, include the phone model, Android version, steps to reproduce, and a screenshot or screen recording where useful.

## Confirmed physical-device result

On **2026-12-28**, a user installed and launched the `0.2.0` debug APK on a physical Android phone and verified hosted OpenAI-compatible narrator connectivity end to end:

- **Test Connection** reached the provider and appeared in its logs.
- Normal Narrative RP initially remained offline because the tested profile was not active for Main RP.
- After assigning that profile as Main, real RP lines reached the provider successfully.

This confirms native Android API requests and basic Narrative RP for `0.2.0` on one real device. The phone model, Android version, and the remainder of the smoke-test checklist were not recorded, so this is not a comprehensive device-compatibility verification.

The `0.4.1` APK (built from commit `795d8c3` with the same local debug keystore as `0.4.0`) was clean-built and statically verified for package metadata, signatures (v1 + v2), alignment, and bundled production assets. It has **not yet been installed or exercised on a physical phone**, so the result above must not be treated as `0.4.1` runtime verification.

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

# OmniPlayr Companion

OmniPlayr Companion connects Android, iPhone, and iPad to a self-hosted OmniPlayr server. Use local discovery or enter your server address manually. The app runs the server’s frontend, including its installed plugins.

External web links open through the system browser. On Android, choose where to save a download in the system file picker. Files generated inside a page, such as backup-code exports, can be up to 32 MiB on Android. On iPhone and iPad, saved files appear in the Files app under **On My iPhone** or **On My iPad** → **OmniPlayr** → **Downloads**.

## Build from source

Install Node.js 22.13+ on the 22.x line, or Node.js 24+. Run these commands from the repository root.

```sh
npm ci
npm run lint
npm run build
```

### Android APK

Install JDK 21 and Android Studio. In Android Studio's SDK Manager, install **Android 16 (API 36)** and the **Android SDK Platform-Tools**. If you build from a terminal, set `JAVA_HOME` to your JDK directory and `ANDROID_HOME` to your Android SDK directory. The app runs on Android 7.0 or later.

After building the web assets, run `npx cap sync android` from the repository root. On macOS or Linux, build a debug APK with the Gradle wrapper.

```sh
cd android
sh ./gradlew :app:assembleDebug
```

On Windows PowerShell, use the batch wrapper.

```powershell
cd android
.\gradlew.bat :app:assembleDebug
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. From the repository root, use `npx cap open android` to open Android Studio and run the app on an emulator or connected device. For a locally signed APK, select **Build → Generate Signed Bundle / APK → APK** in Android Studio, use your release keystore, and select the **release** build type.

### iPhone and iPad

Use a Mac with Xcode 26 or later and CocoaPods (`pod`). Install an iOS Simulator runtime in Xcode. The app targets iOS and iPadOS 16.2 or later.

After building the web assets, sync the iOS project and open the workspace.

```sh
npx cap sync ios
npx cap open ios
```

Select the **App** scheme and an iPhone or iPad simulator, then press **Run**. To compile an unsigned simulator build from the terminal, run this from the repository root.

```sh
xcodebuild -workspace ios/App/App.xcworkspace -scheme App \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath ios/App/build CODE_SIGNING_ALLOWED=NO build
```

The simulator app is at `ios/App/build/Build/Products/Debug-iphonesimulator/App.app`. For a device build, select your device and a development team under **App → Signing & Capabilities**, then press **Run** and allow Local Network access when prompted. To prepare a distribution build, select **Any iOS Device (arm64)** and use **Product → Archive**, then choose a distribution method in Xcode Organizer.

## Publish an Android release

The [Android release workflow](.github/workflows/android-release.yml) runs when you push a version tag such as `v1.0.0`. It runs lint and Android unit tests, builds and signs the APK, then creates a GitHub Release with generated notes and an asset named `OmniPlayr-Companion-v1.0.0.apk`. The tag supplies the Android version name. The workflow run number supplies the Android version code.

### Set up signing once

Use your existing Android release keystore if you have one. Otherwise, create one with JDK 21.

```sh
keytool -genkeypair -v -storetype PKCS12 -keystore omniplayr-release.p12 \
  -alias omniplayr -keyalg RSA -keysize 2048 -validity 10000
```

In GitHub, go to **Settings → Secrets and variables → Actions** and add these repository secrets.

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded contents of your keystore file |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Signing key alias, such as `omniplayr` |
| `ANDROID_KEY_PASSWORD` | Signing key password. For the PKCS12 example, use the keystore password. |

With the GitHub CLI authenticated, you can upload the encoded keystore directly from the repository root. On macOS or Linux, use `base64 < omniplayr-release.p12 | gh secret set ANDROID_KEYSTORE_BASE64`. On Windows PowerShell, use the following command.

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path .\omniplayr-release.p12).Path)) |
    gh secret set ANDROID_KEYSTORE_BASE64
```

Store a backup of the keystore securely and reuse the same key for future releases so Android can install them as updates.

### Trigger a release

Once the workflow and signing secrets are in place, tag the commit you want to release and push the tag.

```sh
git tag -a v1.0.0 -m "OmniPlayr Companion v1.0.0"
git push origin v1.0.0
```

Check **Actions → Android release** for build progress. The signed APK appears under **Releases → Assets** after the workflow succeeds.

## Server frontend and plugins

For Spotify lock-screen and system media controls on Android, use Companion 1.0.4 or newer with both halves of the `spotify@built-in` plugin at 2.5.2 or newer.

The onboarding UI lives in `src/pages/onboarding/`. Shared backend routing and the Android connection screen assets live in `src/native/webview/`.

For local frontend plugin development, add an `index.ts` or `index.tsx` under `frontend/src/local-plugins/<plugin-id>/` in OmniPlayr Server. Export an `init()` function and use helpers such as `registerTab` or `registerPlayerAction` from `@omniplayr/plugins`. Installed plugins are bundled from `frontend/src/plugins/` in the server project.

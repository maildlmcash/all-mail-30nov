// Generates a ready-to-build Capacitor project (Android + iOS) that wraps a published site,
// with GitHub Actions workflows that produce APK/AAB and an iOS build.
import { iconSvg, normTheme, type SiteDoc } from '@aiw/renderer';
import { zip } from './zip.ts';

export interface AppConfig { appName: string; appId: string; version: string; splashColor?: string }

export const APP_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,5}$/;

export function capacitorProject(doc: SiteDoc, siteUrl: string, cfg: AppConfig): Buffer {
  const t = normTheme(doc.theme);
  const host = new URL(siteUrl).host;
  const slug = cfg.appId.split('.').pop() || 'app';
  const bg = cfg.splashColor || t.colors.bg;
  const pkg = {
    name: slug.replace(/_/g, '-'),
    version: cfg.version,
    private: true,
    scripts: {
      'add:android': 'cap add android',
      'add:ios': 'cap add ios',
      icons: `capacitor-assets generate --iconBackgroundColor "${t.colors.primary}" --splashBackgroundColor "${bg}"`,
      sync: 'cap sync',
      'open:android': 'cap open android',
      'open:ios': 'cap open ios',
    },
    dependencies: { '@capacitor/android': '^7.0.0', '@capacitor/core': '^7.0.0', '@capacitor/ios': '^7.0.0', '@capacitor/splash-screen': '^7.0.0', '@capacitor/status-bar': '^7.0.0' },
    devDependencies: { '@capacitor/assets': '^3.0.5', '@capacitor/cli': '^7.0.0' },
  };
  const capConfig = {
    appId: cfg.appId,
    appName: cfg.appName,
    webDir: 'www',
    server: { url: siteUrl, cleartext: false, allowNavigation: [host] },
    android: { allowMixedContent: false },
    ios: { contentInset: 'automatic', limitsNavigationsToAppBoundDomains: false },
    plugins: { SplashScreen: { launchShowDuration: 900, backgroundColor: bg, showSpinner: false }, StatusBar: { backgroundColor: t.colors.primary } },
  };
  const www = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${cfg.appName}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${bg};font-family:system-ui,sans-serif;color:${t.colors.text}}</style></head><body><p>Loading…</p><script>location.replace(${JSON.stringify(siteUrl)});</script></body></html>`;
  const android = `name: Build Android
on:
  workflow_dispatch:
  push:
    branches: [main]
jobs:
  android:
    runs-on: ubuntu-latest
    env:
      KEYSTORE_B64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
      KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
      KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
      KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 21
      - run: npm install
      - run: npx cap add android
      - run: npm run icons || true
      - run: npx cap sync android
      - name: Build debug APK and release bundle
        run: cd android && chmod +x gradlew && ./gradlew assembleDebug bundleRelease
      - name: Sign release bundle (when signing secrets are set)
        if: env.KEYSTORE_B64 != ''
        run: |
          echo "$KEYSTORE_B64" | base64 -d > upload.jks
          jarsigner -keystore upload.jks -storepass "$KEYSTORE_PASSWORD" -keypass "$KEY_PASSWORD" android/app/build/outputs/bundle/release/app-release.aab "$KEY_ALIAS"
      - uses: actions/upload-artifact@v4
        with:
          name: android-builds
          path: |
            android/app/build/outputs/apk/debug/*.apk
            android/app/build/outputs/bundle/release/*.aab
`;
  const ios = `name: Build iOS
on:
  workflow_dispatch:
jobs:
  ios:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install
      - run: npx cap add ios
      - run: npm run icons || true
      - run: npx cap sync ios
      - name: Build for the iOS simulator (no signing needed)
        run: |
          cd ios/App
          if [ -d App.xcworkspace ]; then TARGET="-workspace App.xcworkspace"; else TARGET="-project App.xcodeproj"; fi
          xcodebuild $TARGET -scheme App -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' build CODE_SIGNING_ALLOWED=NO
      # For App Store builds add your signing certificate and provisioning profile (e.g. with fastlane match),
      # then run: xcodebuild archive ... && xcodebuild -exportArchive ... and upload with fastlane pilot.
`;
  const readme = `# ${cfg.appName} – mobile app

This project wraps **${siteUrl}** in a native Android and iOS app using Capacitor.

## Build on your computer
1. Install Node.js 22+, Android Studio (for Android) and Xcode (for iOS, macOS only).
2. \`npm install\`
3. \`npm run add:android\` and/or \`npm run add:ios\`
4. \`npm run icons\` (creates app icons and splash screens from \`assets/logo.svg\`)
5. \`npm run sync\`, then \`npm run open:android\` or \`npm run open:ios\` and press Run.

## Build in the cloud (GitHub Actions)
Push this folder to a GitHub repository. The workflows in \`.github/workflows\` build a debug APK,
a release AAB and an iOS simulator build. Add your Android upload keystore as repository secrets
(ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD) to sign the AAB.

## Publish to the stores
- Google Play: create an app in Play Console, upload the signed \`.aab\`, complete the store listing.
- Apple App Store: you need an Apple Developer account. Archive in Xcode and upload with Transporter or fastlane.
- Apple's App Review Guideline 4.2 can reject apps that only repackage a website. Add native value
  (push notifications, offline content, device features) before submitting to the App Store.

## Links that open the app
Android App Links: run \`keytool -list -v -keystore upload.jks\`, copy the SHA-256 fingerprint and paste it
in the site's Mobile app settings. The site then serves \`/.well-known/assetlinks.json\` automatically.
iOS Universal Links: enter your Apple Team ID and bundle ID (${cfg.appId}) in the same settings page;
\`/.well-known/apple-app-site-association\` is generated for you. Add the Associated Domains capability
\`applinks:${host}\` in Xcode.
`;
  return zip([
    { name: 'package.json', data: JSON.stringify(pkg, null, 2) },
    { name: 'capacitor.config.json', data: JSON.stringify(capConfig, null, 2) },
    { name: 'www/index.html', data: www },
    { name: 'assets/logo.svg', data: iconSvg(cfg.appName, t.colors) },
    { name: '.github/workflows/android.yml', data: android },
    { name: '.github/workflows/ios.yml', data: ios },
    { name: '.gitignore', data: 'node_modules/\nandroid/\nios/\n*.jks\n' },
    { name: 'README.md', data: readme },
  ]);
}

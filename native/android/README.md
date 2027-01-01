# FinDeck Android Packaging (Capacitor 7)

This isolated workspace wraps `../../dist` into a signed Android `.apk` via GitHub Actions (`.github/workflows/release-apps.yml`) without adding runtime npm dependencies to the root web project.

## Permanent Release Signing Key (Required for Tagged Releases)

- **Formal `v*` tag releases** and **public GitHub Releases (`publish_release=true`)** strictly fail closed unless all 4 permanent keystore secrets are configured, guaranteeing that classmates can **upgrade future `.apk` versions in place without uninstalling** or losing local study progress.
- **Partial secret configuration (1–3 of 4)** always fails closed to prevent silent signature mismatches.
- **Artifact-only test builds** can be triggered via **Actions → Build & Release FinDeck Apps → Run workflow** with `allow_ephemeral_signing=true` and `publish_release=false` to download and self-test an APK from Actions Artifacts without publishing an un-upgradable public Release.

### Creating & Storing Your Permanent Keystore (One-Time Setup)

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore findeck-release.keystore \
  -alias findeck -keyalg RSA -keysize 2048 -validity 10000
```

Base64-encode `findeck-release.keystore` and add four secrets under **Settings → Secrets and variables → Actions**:

- `ANDROID_KEYSTORE_BASE64`: base64 contents of `findeck-release.keystore`
- `ANDROID_KEYSTORE_PASSWORD`: keystore password
- `ANDROID_KEY_ALIAS`: `findeck`
- `ANDROID_KEY_PASSWORD`: key password

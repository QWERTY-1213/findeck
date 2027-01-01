import { describe, expect, it } from 'vitest';
import {
  buildMainActivitySource,
  parseVersionCode,
  patchGradleText,
} from '../../native/android/scripts/prepare-android.mjs';

const SAMPLE_CAPACITOR_GRADLE = `apply plugin: 'com.android.application'

android {
    namespace "io.github.qwerty1213.findeck"
    compileSdk rootProject.ext.compileSdkVersion
    defaultConfig {
        applicationId "io.github.qwerty1213.findeck"
        minSdkVersion rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
        versionCode 1
        versionName "1.0"
    }
    buildTypes {
        release {
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'
        }
    }
}
`;

describe('prepare-android Gradle patcher & versionCode bounds', () => {
  it('injects signingConfig strictly inside buildTypes.release and NEVER inside signingConfigs.release', () => {
    const patched = patchGradleText(SAMPLE_CAPACITOR_GRADLE, '3.2.0', 30200);

    expect(patched).toContain('versionCode 30200');
    expect(patched).toContain('versionName "3.2.0"');

    const signingIdx = patched.indexOf('signingConfigs {');
    const buildTypesIdx = patched.indexOf('buildTypes {');
    const signingConfigAssignIdx = patched.indexOf('signingConfig signingConfigs.release');

    expect(signingIdx).toBeGreaterThan(-1);
    expect(buildTypesIdx).toBeGreaterThan(signingIdx);
    // CRITICAL INVARIANT: assignment MUST appear AFTER `buildTypes {`, never inside `signingConfigs`
    expect(signingConfigAssignIdx).toBeGreaterThan(buildTypesIdx);

    const signingSection = patched.slice(signingIdx, buildTypesIdx);
    expect(signingSection).not.toContain('signingConfig signingConfigs.release');

    // Idempotent on second invocation
    const patchedAgain = patchGradleText(patched, '3.2.1', 30201);
    expect(patchedAgain).toContain('versionCode 30201');
    expect(patchedAgain).toContain('versionName "3.2.1"');
    expect(patchedAgain.match(/signingConfigs \{/g)?.length).toBe(1);
    expect(patchedAgain.match(/signingConfig signingConfigs\.release/g)?.length).toBe(1);
  });

  it('computes collision-free versionCode and rejects out-of-range semver components', () => {
    expect(parseVersionCode('3.2.0')).toBe(30200);
    expect(parseVersionCode('v3.12.4')).toBe(31204);
    expect(parseVersionCode('1.99.99')).toBe(19999);
    expect(() => parseVersionCode('1.1.100')).toThrow();
    expect(() => parseVersionCode('1.100.0')).toThrow();
    expect(() => parseVersionCode('0.0.0')).toThrow();
    expect(() => parseVersionCode('not-a-version')).toThrow();
  });

  it('generates valid MainActivity.java free of illegal Java string escape sequences', () => {
    const java = buildMainActivitySource();
    expect(java).toContain('package io.github.qwerty1213.findeck;');
    expect(java).toContain('setSupportMultipleWindows(false)');
    expect(java).toContain('MediaStore.Downloads');
    expect(java).toContain('getContentResolver().delete(insertedUri');
    expect(java).toContain('File.createTempFile("findeck-", ".tmp", outDir)');
    expect(java).toContain('while (base.startsWith("."))');

    // Scan every double-quoted Java string literal and reject illegal escapes like `\.`
    let i = 0;
    while (i < java.length) {
      if (java[i] === '"') {
        i += 1;
        while (i < java.length && java[i] !== '"') {
          if (java[i] === '\\') {
            const next = java[i + 1];
            expect(
              ['b', 't', 'n', 'f', 'r', '"', "'", '\\', 'u', '0', '1', '2', '3', '4', '5', '6', '7'],
              `Illegal Java escape \\${next} in MainActivity.java`
            ).toContain(next);
            i += 2;
            continue;
          }
          i += 1;
        }
      }
      i += 1;
    }

    const openBraces = (java.match(/\{/g) || []).length;
    const closeBraces = (java.match(/\}/g) || []).length;
    expect(openBraces).toBe(closeBraces);
  });
});

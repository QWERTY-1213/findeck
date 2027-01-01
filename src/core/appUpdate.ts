/**
 * Pure, zero-DOM native-app update checker and release metadata sanitizer.
 *
 * Designed exclusively for packaged offline shells (Android Capacitor APK &
 * Windows Tauri EXE). Browser / PWA users already receive live updates via
 * Service Worker and never trigger GitHub Releases API checks.
 *
 * Security & privacy invariants:
 * - Zero DOM / browser-global references (`src/core/**` Mini-Program invariant).
 * - Strict HTTPS + trusted GitHub repository path allowlist for release pages
 *   and binary download URLs (blocks open redirects, http:, javascript:, and
 *   untrusted third-party hosts).
 * - Never prompts for draft or prerelease tags; compares strict numeric SemVer
 *   tuples (rejecting leading zeros and oversized integers) so `3.2.10 > 3.2.2`.
 * - Cache entries bind schemaVersion + nativeShell + repoSlug and track
 *   `nextCheckAt` separately from `checkedAt`.
 */

import type { NativeAppShell } from './appPlatform';

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseTag: string;
  downloadUrl: string;
  releasePageUrl: string;
  assetName: string | null;
  secondaryDownloadUrl: string | null;
  secondaryAssetName: string | null;
  publishedAt: string | null;
  checkedAt: number;
}

export interface AppUpdateCheckCache {
  schemaVersion: 1;
  nativeShell: NativeAppShell;
  repoSlug: string;
  checkedAt: number;
  nextCheckAt: number;
  latestVersion: string | null;
  releaseTag: string | null;
  downloadUrl: string | null;
  releasePageUrl: string | null;
  assetName: string | null;
  secondaryDownloadUrl: string | null;
  secondaryAssetName: string | null;
  publishedAt: string | null;
}

export interface GitHubReleaseAssetLike {
  name?: unknown;
  browser_download_url?: unknown;
}

export interface GitHubReleasePayloadLike {
  tag_name?: unknown;
  html_url?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

export const CACHE_SCHEMA_VERSION = 1 as const;
export const DEFAULT_GITHUB_REPO_SLUG = 'QWERTY-1213/findeck';
export const DEFAULT_RELEASES_API_URL = `https://api.github.com/repos/${DEFAULT_GITHUB_REPO_SLUG}/releases/latest`;
export const DEFAULT_UPDATE_CHECK_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const RATE_LIMIT_MIN_BACKOFF_MS = 15 * 60 * 1000; // 15 minutes
export const RATE_LIMIT_DEFAULT_BACKOFF_MS = 2 * 60 * 60 * 1000; // 2 hours
export const RATE_LIMIT_MAX_BACKOFF_MS = 6 * 60 * 60 * 1000; // 6 hours

const MAX_SEMVER_COMPONENT = 999_999;
const ANDROID_APK_ASSET_NAME = 'FinDeck-Android.apk';
const WINDOWS_SETUP_ASSET_NAME = 'FinDeck-Windows-Setup.exe';
const WINDOWS_PORTABLE_ASSET_NAME = 'FinDeck-Windows-Portable.exe';

const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_API_LATEST_RE =
  /^https:\/\/api\.github\.com\/repos\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/releases\/latest\/?$/i;

function isValidRepoSlug(slug: string): boolean {
  if (!REPO_SLUG_RE.test(slug)) return false;
  const parts = slug.split('/');
  if (parts.length !== 2) return false;
  return parts[0] !== '.' && parts[0] !== '..' && parts[1] !== '.' && parts[1] !== '..';
}
const STABLE_SEMVER_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/i;
const CURRENT_SEMVER_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/i;

function parseBoundedTuple(
  majRaw: string,
  minRaw: string,
  patRaw: string
): [number, number, number] | null {
  const major = Number(majRaw);
  const minor = Number(minRaw);
  const patch = Number(patRaw);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch) ||
    major < 0 ||
    minor < 0 ||
    patch < 0 ||
    major > MAX_SEMVER_COMPONENT ||
    minor > MAX_SEMVER_COMPONENT ||
    patch > MAX_SEMVER_COMPONENT
  ) {
    return null;
  }
  return [major, minor, patch];
}

/**
 * Normalizes an installed app's current version, preserving valid prerelease
 * identifiers (e.g. `3.2.2-rc.1`) while stripping leading `v` and build metadata.
 */
export function normalizeCurrentVersion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = CURRENT_SEMVER_RE.exec(raw.trim());
  if (!m) return null;
  const tuple = parseBoundedTuple(m[1], m[2], m[3]);
  if (!tuple) return null;
  const pre = m[4] || '';
  return `${tuple[0]}.${tuple[1]}.${tuple[2]}${pre}`;
}

export function getCurrentAppVersion(): string {
  const raw =
    typeof __FINDECK_APP_VERSION__ === 'string' ? __FINDECK_APP_VERSION__.trim() : '';
  return normalizeCurrentVersion(raw) ?? '0.0.0';
}

/**
 * Parses a strict stable semantic version (`v?major.minor.patch`, no leading zeros,
 * no prerelease suffix, bounded integers).
 */
export function parseStableSemver(raw: unknown): [number, number, number] | null {
  if (typeof raw !== 'string') return null;
  const m = STABLE_SEMVER_RE.exec(raw.trim());
  if (!m) return null;
  return parseBoundedTuple(m[1], m[2], m[3]);
}

export function normalizeStableSemver(raw: unknown): string | null {
  const parsed = parseStableSemver(raw);
  if (!parsed) return null;
  return `${parsed[0]}.${parsed[1]}.${parsed[2]}`;
}

function parseCurrentVersionInfo(
  raw: unknown
): { tuple: [number, number, number]; hasPrerelease: boolean } | null {
  if (typeof raw !== 'string') return null;
  const m = CURRENT_SEMVER_RE.exec(raw.trim());
  if (!m) return null;
  const tuple = parseBoundedTuple(m[1], m[2], m[3]);
  if (!tuple) return null;
  return { tuple, hasPrerelease: Boolean(m[4]) };
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseStableSemver(a);
  const pb = parseStableSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

/**
 * Compares installed `currentVersion` (which may include a `-prerelease` suffix)
 * against a stable release `candidateVersion`.
 */
export function isNewerVersion(currentVersion: string, candidateVersion: string): boolean {
  const cur = parseCurrentVersionInfo(currentVersion);
  const cand = parseStableSemver(candidateVersion);
  if (!cur || !cand) return false;
  // Treat 0.0.0 (unconfigured fallback) as non-comparable so dev/tests never spuriously nag
  if (cur.tuple[0] === 0 && cur.tuple[1] === 0 && cur.tuple[2] === 0) return false;
  for (let i = 0; i < 3; i += 1) {
    if (cur.tuple[i] < cand[i]) return true;
    if (cur.tuple[i] > cand[i]) return false;
  }
  // Equal numeric core: e.g. installed `3.2.2-rc.1` is older than stable `3.2.2`
  return cur.hasPrerelease;
}

/**
 * Returns true if a stored dismissal version is invalid or already satisfied
 * by the installed `currentVersion` (so it can be safely cleaned up).
 */
export function isDismissedVersionStale(
  dismissedVersion: string | null | undefined,
  currentVersion: string
): boolean {
  if (!dismissedVersion) return false;
  const dismissedTuple = parseStableSemver(dismissedVersion);
  if (!dismissedTuple) return true;
  const cur = parseCurrentVersionInfo(currentVersion);
  if (!cur) return false;
  for (let i = 0; i < 3; i += 1) {
    if (cur.tuple[i] > dismissedTuple[i]) return true;
    if (cur.tuple[i] < dismissedTuple[i]) return false;
  }
  // Equal core: stale only if installed build is stable (not prerelease)
  return !cur.hasPrerelease;
}

export function resolveReleasesApiConfig(
  overrides?: Partial<Record<'VITE_RELEASES_API_URL', string>>
): { apiUrl: string; repoSlug: string } {
  const metaEnv =
    overrides ??
    ((typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env) ||
      {});
  const candidate =
    typeof metaEnv.VITE_RELEASES_API_URL === 'string'
      ? metaEnv.VITE_RELEASES_API_URL.trim()
      : '';
  if (candidate) {
    const m = GITHUB_API_LATEST_RE.exec(candidate);
    if (m && isValidRepoSlug(m[1])) {
      return {
        apiUrl: `https://api.github.com/repos/${m[1]}/releases/latest`,
        repoSlug: m[1],
      };
    }
  }
  return {
    apiUrl: DEFAULT_RELEASES_API_URL,
    repoSlug: DEFAULT_GITHUB_REPO_SLUG,
  };
}

export function isTrustedGitHubReleaseUrl(
  candidate: unknown,
  repoSlug = DEFAULT_GITHUB_REPO_SLUG
): string | null {
  if (typeof candidate !== 'string' || !isValidRepoSlug(repoSlug)) return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname.toLowerCase() !== 'github.com' ||
      parsed.port !== '' ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    const expectedPrefix = `/${repoSlug.toLowerCase()}/releases/`;
    const normalizedPath = parsed.pathname.toLowerCase();
    if (
      !normalizedPath.startsWith(expectedPrefix) ||
      normalizedPath.includes('..') ||
      normalizedPath.includes('%2e') ||
      normalizedPath.includes('\\')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function findNamedAsset(
  assets: unknown,
  targetName: string,
  repoSlug: string
): { name: string; url: string } | null {
  if (!Array.isArray(assets)) return null;
  const targetLower = targetName.toLowerCase();
  const downloadPrefix = `/${repoSlug.toLowerCase()}/releases/download/`;
  for (const raw of assets) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as GitHubReleaseAssetLike;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (name.toLowerCase() !== targetLower) continue;
    const safeUrl = isTrustedGitHubReleaseUrl(item.browser_download_url, repoSlug);
    if (safeUrl) {
      try {
        const u = new URL(safeUrl);
        if (u.pathname.toLowerCase().startsWith(downloadPrefix)) {
          return { name, url: safeUrl };
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function selectPlatformAssets(
  assets: unknown,
  nativeShell: NativeAppShell,
  repoSlug: string
): {
  primary: { name: string; url: string } | null;
  secondary: { name: string; url: string } | null;
} {
  if (nativeShell === 'capacitor-android') {
    return {
      primary: findNamedAsset(assets, ANDROID_APK_ASSET_NAME, repoSlug),
      secondary: null,
    };
  }
  if (nativeShell === 'tauri-desktop') {
    const setup = findNamedAsset(assets, WINDOWS_SETUP_ASSET_NAME, repoSlug);
    const portable = findNamedAsset(assets, WINDOWS_PORTABLE_ASSET_NAME, repoSlug);
    if (setup) {
      return { primary: setup, secondary: portable };
    }
    return { primary: portable, secondary: null };
  }
  return { primary: null, secondary: null };
}

export type GitHubReleaseEvaluation =
  | { kind: 'update-available'; update: AppUpdateInfo }
  | { kind: 'up-to-date'; latestVersion: string; checkedAt: number }
  | { kind: 'invalid' };

/**
 * Evaluates a GitHub `/releases/latest` JSON payload, strictly distinguishing
 * "valid release, already up to date" from malformed / captive-portal / draft
 * payloads so campus captive portals never poison the 6-hour cache.
 */
export function evaluateGitHubLatestRelease(
  payload: unknown,
  options: {
    currentVersion: string;
    nativeShell: NativeAppShell;
    repoSlug?: string;
    checkedAt?: number;
  }
): GitHubReleaseEvaluation {
  if (!payload || typeof payload !== 'object') return { kind: 'invalid' };
  const rec = payload as GitHubReleasePayloadLike;
  if (rec.draft === true || rec.prerelease === true) return { kind: 'invalid' };

  const rawTag = typeof rec.tag_name === 'string' ? rec.tag_name.trim() : '';
  const latestVersion = normalizeStableSemver(rawTag);
  if (!latestVersion) return { kind: 'invalid' };

  const checkedAt =
    typeof options.checkedAt === 'number' && Number.isFinite(options.checkedAt)
      ? options.checkedAt
      : Date.now();

  if (!isNewerVersion(options.currentVersion, latestVersion)) {
    return { kind: 'up-to-date', latestVersion, checkedAt };
  }

  const repoSlug =
    options.repoSlug && isValidRepoSlug(options.repoSlug)
      ? options.repoSlug
      : DEFAULT_GITHUB_REPO_SLUG;

  // Preserve exact tag_name (e.g. "3.2.2" vs "v3.2.2") so fallback release tag URL never 404s.
  const releaseTag = rawTag;
  const fallbackPageUrl = `https://github.com/${repoSlug}/releases/tag/${encodeURIComponent(releaseTag)}`;
  const releasePageUrl = isTrustedGitHubReleaseUrl(rec.html_url, repoSlug) ?? fallbackPageUrl;
  const { primary, secondary } = selectPlatformAssets(rec.assets, options.nativeShell, repoSlug);
  const publishedAt =
    typeof rec.published_at === 'string' && rec.published_at.trim().length <= 40
      ? rec.published_at.trim()
      : null;

  return {
    kind: 'update-available',
    update: {
      currentVersion:
        normalizeCurrentVersion(options.currentVersion) ?? options.currentVersion.trim(),
      latestVersion,
      releaseTag,
      downloadUrl: primary ? primary.url : releasePageUrl,
      releasePageUrl,
      assetName: primary ? primary.name : null,
      secondaryDownloadUrl: secondary ? secondary.url : null,
      secondaryAssetName: secondary ? secondary.name : null,
      publishedAt,
      checkedAt,
    },
  };
}

export function parseGitHubLatestRelease(
  payload: unknown,
  options: {
    currentVersion: string;
    nativeShell: NativeAppShell;
    repoSlug?: string;
    checkedAt?: number;
  }
): AppUpdateInfo | null {
  const result = evaluateGitHubLatestRelease(payload, options);
  return result.kind === 'update-available' ? result.update : null;
}

export function computeRateLimitBackoffMs(
  retryAfterHeader: string | null | undefined,
  nowMs: number
): number {
  if (retryAfterHeader && typeof retryAfterHeader === 'string') {
    const trimmed = retryAfterHeader.trim();
    if (/^\d+$/.test(trimmed)) {
      const secs = Number(trimmed);
      if (Number.isFinite(secs) && secs >= 0) {
        return Math.min(
          RATE_LIMIT_MAX_BACKOFF_MS,
          Math.max(RATE_LIMIT_MIN_BACKOFF_MS, secs * 1000)
        );
      }
    } else {
      const parsedDate = Date.parse(trimmed);
      if (Number.isFinite(parsedDate)) {
        const delta = parsedDate - nowMs;
        return Math.min(RATE_LIMIT_MAX_BACKOFF_MS, Math.max(RATE_LIMIT_MIN_BACKOFF_MS, delta));
      }
    }
  }
  return RATE_LIMIT_DEFAULT_BACKOFF_MS;
}

export function shouldRunUpdateCheck(
  cache: AppUpdateCheckCache | null,
  nowMs: number,
  force = false
): boolean {
  if (force) return true;
  if (!cache || !Number.isFinite(cache.nextCheckAt) || cache.nextCheckAt <= 0) return true;
  // Recover cleanly if system clock moved backward beyond max TTL
  if (cache.nextCheckAt - nowMs > DEFAULT_UPDATE_CHECK_TTL_MS) return true;
  return nowMs >= cache.nextCheckAt;
}

export function isUpdateDismissed(
  dismissedVersion: string | null | undefined,
  latestVersion: string
): boolean {
  if (!dismissedVersion) return false;
  const cmp = compareSemver(dismissedVersion, latestVersion);
  return cmp !== null && cmp >= 0;
}

export function parseCachedUpdate(
  rawJson: string | null | undefined,
  expectedShell: NativeAppShell,
  expectedRepoSlug = DEFAULT_GITHUB_REPO_SLUG
): AppUpdateCheckCache | null {
  if (!rawJson || typeof rawJson !== 'string') return null;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.schemaVersion !== CACHE_SCHEMA_VERSION) return null;
    if (parsed.nativeShell !== expectedShell) return null;
    if (
      typeof parsed.repoSlug !== 'string' ||
      parsed.repoSlug.toLowerCase() !== expectedRepoSlug.toLowerCase()
    ) {
      return null;
    }

    const checkedAt = Number(parsed.checkedAt);
    const nextCheckAt = Number(parsed.nextCheckAt);
    if (
      !Number.isFinite(checkedAt) ||
      checkedAt <= 0 ||
      !Number.isFinite(nextCheckAt) ||
      nextCheckAt <= 0
    ) {
      return null;
    }

    const latestVersion = normalizeStableSemver(parsed.latestVersion);
    if (!latestVersion) {
      return {
        schemaVersion: CACHE_SCHEMA_VERSION,
        nativeShell: expectedShell,
        repoSlug: expectedRepoSlug,
        checkedAt,
        nextCheckAt,
        latestVersion: null,
        releaseTag: null,
        downloadUrl: null,
        releasePageUrl: null,
        assetName: null,
        secondaryDownloadUrl: null,
        secondaryAssetName: null,
        publishedAt: null,
      };
    }

    const rawTag =
      typeof parsed.releaseTag === 'string' && normalizeStableSemver(parsed.releaseTag) === latestVersion
        ? parsed.releaseTag.trim()
        : `v${latestVersion}`;
    const fallbackPage = `https://github.com/${expectedRepoSlug}/releases/tag/${encodeURIComponent(rawTag)}`;
    const releasePageUrl =
      isTrustedGitHubReleaseUrl(parsed.releasePageUrl, expectedRepoSlug) ?? fallbackPage;
    const downloadUrl =
      isTrustedGitHubReleaseUrl(parsed.downloadUrl, expectedRepoSlug) ?? releasePageUrl;
    const assetName =
      downloadUrl !== releasePageUrl &&
      typeof parsed.assetName === 'string' &&
      parsed.assetName.trim().length > 0
        ? parsed.assetName.trim().slice(0, 120)
        : null;
    const secondaryDownloadUrl = isTrustedGitHubReleaseUrl(
      parsed.secondaryDownloadUrl,
      expectedRepoSlug
    );
    const secondaryAssetName =
      secondaryDownloadUrl &&
      typeof parsed.secondaryAssetName === 'string' &&
      parsed.secondaryAssetName.trim().length > 0
        ? parsed.secondaryAssetName.trim().slice(0, 120)
        : null;
    const publishedAt =
      typeof parsed.publishedAt === 'string' && parsed.publishedAt.trim().length <= 40
        ? parsed.publishedAt.trim()
        : null;

    return {
      schemaVersion: CACHE_SCHEMA_VERSION,
      nativeShell: expectedShell,
      repoSlug: expectedRepoSlug,
      checkedAt,
      nextCheckAt,
      latestVersion,
      releaseTag: rawTag,
      downloadUrl,
      releasePageUrl,
      assetName,
      secondaryDownloadUrl,
      secondaryAssetName,
      publishedAt,
    };
  } catch {
    return null;
  }
}

export function serializeCachedUpdate(cache: AppUpdateCheckCache): string {
  return JSON.stringify(cache);
}

export function resolveUpdateInfoFromCache(
  cache: AppUpdateCheckCache | null,
  currentVersion: string,
  dismissedVersion: string | null | undefined
): AppUpdateInfo | null {
  if (!cache || !cache.latestVersion || !cache.releaseTag || !cache.downloadUrl || !cache.releasePageUrl) {
    return null;
  }
  if (!isNewerVersion(currentVersion, cache.latestVersion)) return null;
  if (isUpdateDismissed(dismissedVersion, cache.latestVersion)) return null;
  return {
    currentVersion: normalizeCurrentVersion(currentVersion) ?? currentVersion.trim(),
    latestVersion: cache.latestVersion,
    releaseTag: cache.releaseTag,
    downloadUrl: cache.downloadUrl,
    releasePageUrl: cache.releasePageUrl,
    assetName: cache.assetName,
    secondaryDownloadUrl: cache.secondaryDownloadUrl,
    secondaryAssetName: cache.secondaryAssetName,
    publishedAt: cache.publishedAt,
    checkedAt: cache.checkedAt,
  };
}

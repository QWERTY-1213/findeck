import type { CloudBackendConfig } from '../data/materialsTypes';
import type { StorageAdapter } from '../data/types';

export const CLOUD_CONFIG_STORAGE_KEY = 'findeck_cloud_config_v1';

const LEGACY_JWT_KEY_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const FORBIDDEN_EXTRA_HEADERS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'apikey',
  'authorization',
]);

export function isLegacyJwtKey(key: string): boolean {
  return LEGACY_JWT_KEY_RE.test(key.trim());
}

function decodeBase64UrlUtf8(segment: string): string | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    if (normalized.length % 4 === 1) return null;
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    if (typeof atob === 'function') {
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      return new TextDecoder().decode(bytes);
    }
    const maybeBuffer = (
      globalThis as { Buffer?: { from(s: string, enc: string): { toString(enc: string): string } } }
    ).Buffer;
    if (maybeBuffer) {
      return maybeBuffer.from(padded, 'base64').toString('utf8');
    }
    return null;
  } catch {
    return null;
  }
}

export function isServiceRoleJwt(key: string): boolean {
  const trimmed = key.trim();
  if (!isLegacyJwtKey(trimmed)) return false;
  const payloadSegment = trimmed.split('.')[1];
  const decoded = decodeBase64UrlUtf8(payloadSegment);
  if (!decoded) return false;
  try {
    const parsed = JSON.parse(decoded) as { role?: unknown };
    return typeof parsed?.role === 'string' && parsed.role.trim().toLowerCase() === 'service_role';
  } catch {
    return false;
  }
}

export function buildSupabaseApiHeaders(
  apiKey: string,
  extra?: Record<string, string>
): Record<string, string> {
  const key = apiKey.trim();
  const headers: Record<string, string> = {
    apikey: key,
  };
  // Supabase publishable keys (`sb_publishable_...`) are non-JWTs and must only be sent in `apikey`.
  // Only legacy 3-segment JWT `anon` keys are also sent in `Authorization: Bearer ...`.
  if (isLegacyJwtKey(key)) {
    headers.Authorization = `Bearer ${key}`;
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (FORBIDDEN_EXTRA_HEADERS.has(k.toLowerCase())) continue;
      headers[k] = v;
    }
  }
  return headers;
}

export function validateCloudConfig(raw: Partial<CloudBackendConfig>):
  | {
      ok: true;
      config: CloudBackendConfig;
    }
  | {
      ok: false;
      error: string;
    } {
  const url = (raw.supabaseUrl ?? '').trim().replace(/\/+$/, '');
  const anonKey = (raw.supabaseAnonKey ?? '').trim();
  const functionName = (raw.functionName ?? 'findeck-materials').trim() || 'findeck-materials';

  if (!url || !anonKey) {
    return {
      ok: false,
      error:
        '请填写完整的 Supabase URL 和 Public Anon / Publishable Key。 / Please enter both Supabase URL and Public Anon / Publishable Key.',
    };
  }
  if (/^sb_secret_/i.test(anonKey)) {
    return {
      ok: false,
      error:
        '禁止在前端填入 Supabase Secret Key（sb_secret_），请改用 Public Anon / Publishable Key。 / Supabase Secret Key (sb_secret_) is prohibited in the browser; use the Public Anon / Publishable Key instead.',
    };
  }
  if (isServiceRoleJwt(anonKey)) {
    return {
      ok: false,
      error:
        '禁止在前端填入 Supabase service_role JWT，请改用 Public Anon / Publishable Key。 / Supabase service_role JWT is prohibited in the browser; use the Public Anon / Publishable Key instead.',
    };
  }
  if (!/^[\x21-\x7e]+$/.test(anonKey)) {
    return {
      ok: false,
      error:
        'Public Anon Key 包含无效字符或空白。 / Public Anon Key contains invalid characters or whitespace.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      ok: false,
      error:
        'Supabase URL 格式无效，请以 https:// 开头。 / Invalid Supabase URL format; expected https://...',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error:
        'Supabase URL 不允许嵌入账号密码。 / Embedded credentials are not allowed in Supabase URL.',
    };
  }

  const isLocalDev =
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !isLocalDev) {
    return {
      ok: false,
      error: '云端连接地址必须使用 HTTPS 协议。 / Cloud endpoint URL must use HTTPS.',
    };
  }

  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(functionName)) {
    return {
      ok: false,
      error:
        'Edge Function 名称仅允许字母、数字、下划线和连字符。 / Edge Function name may only contain letters, digits, underscores, and hyphens.',
    };
  }

  return {
    ok: true,
    config: {
      supabaseUrl: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, ''),
      supabaseAnonKey: anonKey,
      functionName,
    },
  };
}

export function loadCloudConfig(
  storage: StorageAdapter,
  envOverrides?: { supabaseUrl?: string; supabaseAnonKey?: string; functionName?: string }
): CloudBackendConfig | null {
  const savedRaw = storage.getItem(CLOUD_CONFIG_STORAGE_KEY);
  if (savedRaw) {
    try {
      const parsed = JSON.parse(savedRaw) as Partial<CloudBackendConfig>;
      const valid = validateCloudConfig(parsed);
      if (valid.ok) return valid.config;
    } catch {
      // fall through to env config
    }
  }

  if (envOverrides?.supabaseUrl && envOverrides?.supabaseAnonKey) {
    const valid = validateCloudConfig(envOverrides);
    if (valid.ok) return valid.config;
  }

  return null;
}

export function saveCloudConfig(storage: StorageAdapter, config: CloudBackendConfig): boolean {
  return storage.setItem(CLOUD_CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function clearCloudConfig(storage: StorageAdapter): void {
  storage.removeItem(CLOUD_CONFIG_STORAGE_KEY);
}

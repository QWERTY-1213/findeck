import { normalizeMaterialAnalysis } from '../core/materialsAnalyzer';
import {
  type AdminVerifyResult,
  type CloudAiAnalyzeRequest,
  type CloudAiAnalyzeResult,
  type CloudBackendConfig,
  type CloudHealthInfo,
  defaultMimeForFormat,
  type MaterialFilePayload,
  type MaterialFormat,
  type MaterialQueryOptions,
  type MaterialRecord,
  type MaterialsRepository,
  type MaterialUpdatePatch,
  type MaterialUploadInput,
  MIN_PASSCODE_LENGTH,
} from '../data/materialsTypes';
import {
  buildSupabaseApiHeaders,
  clearCloudConfig,
  CLOUD_CONFIG_STORAGE_KEY,
  isLegacyJwtKey,
  isServiceRoleJwt,
  loadCloudConfig,
  saveCloudConfig,
  validateCloudConfig,
} from './cloudConfig';

export {
  buildSupabaseApiHeaders,
  clearCloudConfig,
  CLOUD_CONFIG_STORAGE_KEY,
  isLegacyJwtKey,
  isServiceRoleJwt,
  loadCloudConfig,
  saveCloudConfig,
  validateCloudConfig,
};

const IDB_NAME = 'findeck_materials_db_v1';
const IDB_VERSION = 1;
const IDB_META_STORE = 'materials_meta';
const IDB_BLOB_STORE = 'materials_blobs';
const CLOUD_TIMEOUT_MS = 15_000;
const CLOUD_FILE_TIMEOUT_MS = 45_000;

interface StoredLocalMaterial extends MaterialRecord {
  passcodeHash?: string;
}

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `mat-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `mat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function hashLocalPasscode(passcode: string): Promise<string> {
  const normalized = passcode.trim();
  if (!normalized) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(`findeck-local-v2:${normalized}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback strictly for non-HTTPS local preview / test environments
  let h = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

function sanitizeStoredRecord(rec: StoredLocalMaterial): MaterialRecord {
  const { passcodeHash: _ignored, ...rest } = rec;
  const normalizedAnalysis = normalizeMaterialAnalysis(rest.analysis);
  const parseStatus =
    rest.parseStatus ??
    (rest.format === 'doc' || rest.format === 'ppt' ? 'legacy_binary' : 'parsed');
  const indexingPolicy =
    rest.indexingPolicy ?? (parseStatus === 'legacy_binary' ? 'skip' : 'indexable');
  return {
    ...rest,
    parseStatus,
    indexingPolicy,
    docType: rest.docType ?? normalizedAnalysis.docType,
    mimeType: defaultMimeForFormat(rest.format),
    analysis: normalizedAnalysis,
    rawTextLoaded: true,
  };
}

function assertValidPrivatePasscode(passcode: string | undefined): string {
  const trimmed = (passcode ?? '').trim();
  if (trimmed.length < MIN_PASSCODE_LENGTH) {
    throw new Error(
      `口令私密资料的访问口令至少需要 ${MIN_PASSCODE_LENGTH} 位字符。 / Private passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`
    );
  }
  return trimmed;
}

/**
 * Pure in-memory MaterialsRepository (deterministic for Vitest & private-mode fallback).
 * Strictly enforces passcode verification for private items (zero truthy adminToken bypass).
 */
export class MemoryMaterialsAdapter implements MaterialsRepository {
  readonly mode = 'local' as const;
  private readonly records = new Map<string, StoredLocalMaterial>();
  private readonly blobs = new Map<string, MaterialFilePayload>();

  async listMaterials(options?: MaterialQueryOptions): Promise<MaterialRecord[]> {
    const passHash = options?.passcode ? await hashLocalPasscode(options.passcode) : '';
    const out: MaterialRecord[] = [];
    for (const rec of this.records.values()) {
      if (
        rec.visibility === 'public' ||
        (passHash && rec.passcodeHash && rec.passcodeHash === passHash)
      ) {
        out.push(sanitizeStoredRecord(rec));
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getMaterialDetail(
    id: string,
    options?: MaterialQueryOptions
  ): Promise<MaterialRecord | null> {
    const rec = this.records.get(id);
    if (!rec) return null;
    if (rec.visibility === 'private') {
      const passHash = options?.passcode ? await hashLocalPasscode(options.passcode) : '';
      if (!passHash || rec.passcodeHash !== passHash) {
        throw new Error('该私密资料需要正确的访问口令。 / Valid passcode required.');
      }
    }
    return sanitizeStoredRecord(rec);
  }

  async getFileBytes(
    id: string,
    options?: MaterialQueryOptions
  ): Promise<MaterialFilePayload | null> {
    const rec = this.records.get(id);
    if (!rec) return null;
    if (rec.visibility === 'private') {
      const passHash = options?.passcode ? await hashLocalPasscode(options.passcode) : '';
      if (!passHash || rec.passcodeHash !== passHash) {
        throw new Error('该私密资料需要正确的访问口令。 / Valid passcode required for private material.');
      }
    }
    const blob = this.blobs.get(id);
    if (!blob) return null;
    return {
      ...blob,
      mimeType: defaultMimeForFormat(rec.format),
    };
  }

  async uploadMaterial(input: MaterialUploadInput): Promise<MaterialRecord> {
    const now = Date.now();
    const id = generateLocalId();
    const canonicalMime = defaultMimeForFormat(input.format);
    let passcodeHash: string | undefined;
    if (input.visibility === 'private') {
      const validPass = assertValidPrivatePasscode(input.passcode);
      passcodeHash = await hashLocalPasscode(validPass);
    }

    const copyBytes = new Uint8Array(input.bytes.byteLength);
    copyBytes.set(input.bytes);

    const normalizedAnalysis = normalizeMaterialAnalysis(input.analysis);
    const resolvedDocType = input.docType ?? normalizedAnalysis.docType;

    const parseStatus =
      input.parseStatus ??
      (input.format === 'doc' || input.format === 'ppt' ? 'legacy_binary' : 'parsed');
    const indexingPolicy =
      input.indexingPolicy ?? (parseStatus === 'legacy_binary' ? 'skip' : 'indexable');

    const record: StoredLocalMaterial = {
      id,
      title: input.title.trim() || input.fileName,
      fileName: input.fileName,
      format: input.format,
      parseStatus,
      indexingPolicy,
      mimeType: canonicalMime,
      sizeBytes: copyBytes.byteLength,
      docType: resolvedDocType,
      moduleTag: input.moduleTag,
      visibility: input.visibility,
      analysis: { ...normalizedAnalysis, docType: resolvedDocType },
      rawText: input.rawText,
      rawTextLoaded: true,
      createdAt: now,
      updatedAt: now,
      source: 'local',
      hasFileBlob: true,
      passcodeHash,
    };

    this.records.set(id, record);
    this.blobs.set(id, {
      bytes: copyBytes,
      mimeType: canonicalMime,
      fileName: input.fileName,
    });
    return sanitizeStoredRecord(record);
  }

  async updateMaterial(id: string, patch: MaterialUpdatePatch): Promise<MaterialRecord> {
    const prev = this.records.get(id);
    if (!prev) {
      throw new Error('未找到要更新的资料记录。 / Material record not found.');
    }
    let passcodeHash = prev.passcodeHash;
    const visibility = patch.visibility ?? prev.visibility;
    if (visibility === 'public') {
      passcodeHash = undefined;
    } else if (patch.passcode?.trim()) {
      passcodeHash = await hashLocalPasscode(assertValidPrivatePasscode(patch.passcode));
    } else if (!passcodeHash) {
      throw new Error(
        `将公开资料改为私密时必须设置至少 ${MIN_PASSCODE_LENGTH} 位访问口令。 / Switching public to private requires a passcode (>= ${MIN_PASSCODE_LENGTH} chars).`
      );
    }

    const nextAnalysis = patch.analysis ? normalizeMaterialAnalysis(patch.analysis) : prev.analysis;
    const nextDocType = patch.docType ?? nextAnalysis.docType ?? prev.docType ?? 'general';
    const updated: StoredLocalMaterial = {
      ...prev,
      title: patch.title !== undefined ? patch.title.trim() || prev.title : prev.title,
      docType: nextDocType,
      moduleTag: patch.moduleTag ?? prev.moduleTag,
      visibility,
      passcodeHash,
      analysis: { ...nextAnalysis, docType: nextDocType },
      updatedAt: Date.now(),
    };
    this.records.set(id, updated);
    return sanitizeStoredRecord(updated);
  }

  async deleteMaterial(id: string): Promise<void> {
    this.records.delete(id);
    this.blobs.delete(id);
  }
}

/**
 * Browser IndexedDB MaterialsRepository with transient-open retry and Memory fallback.
 */
export class LocalIndexedDBMaterialsAdapter implements MaterialsRepository {
  readonly mode = 'local' as const;
  private db: IDBDatabase | null = null;
  private openingPromise: Promise<IDBDatabase | null> | null = null;
  private degradedToMemory = false;
  private readonly fallback = new MemoryMaterialsAdapter();

  private openDb(): Promise<IDBDatabase | null> {
    if (this.degradedToMemory) return Promise.resolve(null);
    if (this.db) return Promise.resolve(this.db);
    if (this.openingPromise) return this.openingPromise;

    this.openingPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        this.degradedToMemory = true;
        this.openingPromise = null;
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_META_STORE)) {
            db.createObjectStore(IDB_META_STORE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(IDB_BLOB_STORE)) {
            db.createObjectStore(IDB_BLOB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => {
          this.db = req.result;
          this.db.onversionchange = () => {
            this.db?.close();
            this.db = null;
          };
          this.openingPromise = null;
          resolve(this.db);
        };
        req.onerror = () => {
          this.degradedToMemory = true;
          this.openingPromise = null;
          resolve(null);
        };
        req.onblocked = () => {
          this.degradedToMemory = true;
          this.openingPromise = null;
          resolve(null);
        };
      } catch {
        this.degradedToMemory = true;
        this.openingPromise = null;
        resolve(null);
      }
    });
    return this.openingPromise;
  }

  private async getAllRaw(db: IDBDatabase): Promise<StoredLocalMaterial[]> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_META_STORE, 'readonly');
      const req = tx.objectStore(IDB_META_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredLocalMaterial[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
  }

  private async getRawById(db: IDBDatabase, id: string): Promise<StoredLocalMaterial | null> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_META_STORE, 'readonly');
      const req = tx.objectStore(IDB_META_STORE).get(id);
      req.onsuccess = () => resolve((req.result as StoredLocalMaterial | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'));
    });
  }

  async listMaterials(options?: MaterialQueryOptions): Promise<MaterialRecord[]> {
    const db = await this.openDb();
    if (!db) return this.fallback.listMaterials(options);

    const all = await this.getAllRaw(db);
    const passHash = options?.passcode ? await hashLocalPasscode(options.passcode) : '';
    return all
      .filter(
        (rec) =>
          rec.visibility === 'public' ||
          (passHash && rec.passcodeHash && rec.passcodeHash === passHash)
      )
      .map(sanitizeStoredRecord)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getMaterialDetail(
    id: string,
    options?: MaterialQueryOptions
  ): Promise<MaterialRecord | null> {
    const db = await this.openDb();
    if (!db) return this.fallback.getMaterialDetail(id, options);

    const rec = await this.getRawById(db, id);
    if (!rec) return null;
    if (rec.visibility === 'private') {
      const passHash = options?.passcode ? await hashLocalPasscode(options.passcode) : '';
      if (!passHash || rec.passcodeHash !== passHash) {
        throw new Error('该私密资料需要正确的访问口令。 / Valid passcode required.');
      }
    }
    return sanitizeStoredRecord(rec);
  }

  async getFileBytes(
    id: string,
    options?: MaterialQueryOptions
  ): Promise<MaterialFilePayload | null> {
    const db = await this.openDb();
    if (!db) return this.fallback.getFileBytes(id, options);

    const rec = await this.getRawById(db, id);
    if (!rec) return null;
    if (rec.visibility === 'private') {
      const passHash = options?.passcode ? await hashLocalPasscode(options.passcode) : '';
      if (!passHash || rec.passcodeHash !== passHash) {
        throw new Error('该私密资料需要正确的访问口令。 / Valid passcode required for private material.');
      }
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_BLOB_STORE, 'readonly');
      const req = tx.objectStore(IDB_BLOB_STORE).get(id);
      req.onsuccess = () => {
        const row = req.result as
          | { id: string; buffer: ArrayBuffer; mimeType: string; fileName: string }
          | undefined;
        if (!row) {
          resolve(null);
          return;
        }
        resolve({
          bytes: new Uint8Array(row.buffer),
          mimeType: defaultMimeForFormat(rec.format),
          fileName: row.fileName,
        });
      };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB blob read failed'));
    });
  }

  async uploadMaterial(input: MaterialUploadInput): Promise<MaterialRecord> {
    const db = await this.openDb();
    if (!db) return this.fallback.uploadMaterial(input);

    const now = Date.now();
    const id = generateLocalId();
    const canonicalMime = defaultMimeForFormat(input.format);
    let passcodeHash: string | undefined;
    if (input.visibility === 'private') {
      const validPass = assertValidPrivatePasscode(input.passcode);
      passcodeHash = await hashLocalPasscode(validPass);
    }

    const copy = new Uint8Array(input.bytes.byteLength);
    copy.set(input.bytes);

    const normalizedAnalysis = normalizeMaterialAnalysis(input.analysis);
    const resolvedDocType = input.docType ?? normalizedAnalysis.docType;
    const parseStatus =
      input.parseStatus ??
      (input.format === 'doc' || input.format === 'ppt' ? 'legacy_binary' : 'parsed');
    const indexingPolicy =
      input.indexingPolicy ?? (parseStatus === 'legacy_binary' ? 'skip' : 'indexable');

    const record: StoredLocalMaterial = {
      id,
      title: input.title.trim() || input.fileName,
      fileName: input.fileName,
      format: input.format,
      parseStatus,
      indexingPolicy,
      mimeType: canonicalMime,
      sizeBytes: copy.byteLength,
      docType: resolvedDocType,
      moduleTag: input.moduleTag,
      visibility: input.visibility,
      analysis: { ...normalizedAnalysis, docType: resolvedDocType },
      rawText: input.rawText,
      rawTextLoaded: true,
      createdAt: now,
      updatedAt: now,
      source: 'local',
      hasFileBlob: true,
      passcodeHash,
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([IDB_META_STORE, IDB_BLOB_STORE], 'readwrite');
      tx.objectStore(IDB_META_STORE).put(record);
      tx.objectStore(IDB_BLOB_STORE).put({
        id,
        buffer: copy.buffer,
        mimeType: canonicalMime,
        fileName: input.fileName,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted (quota or private mode)'));
    });

    return sanitizeStoredRecord(record);
  }

  async updateMaterial(id: string, patch: MaterialUpdatePatch): Promise<MaterialRecord> {
    const db = await this.openDb();
    if (!db) return this.fallback.updateMaterial(id, patch);

    const prev = await this.getRawById(db, id);
    if (!prev) {
      throw new Error('未找到要更新的资料记录。 / Material record not found.');
    }

    let passcodeHash = prev.passcodeHash;
    const visibility = patch.visibility ?? prev.visibility;
    if (visibility === 'public') {
      passcodeHash = undefined;
    } else if (patch.passcode?.trim()) {
      passcodeHash = await hashLocalPasscode(assertValidPrivatePasscode(patch.passcode));
    } else if (!passcodeHash) {
      throw new Error(
        `将公开资料改为私密时必须设置至少 ${MIN_PASSCODE_LENGTH} 位访问口令。 / Switching public to private requires a passcode (>= ${MIN_PASSCODE_LENGTH} chars).`
      );
    }

    const nextAnalysis = patch.analysis ? normalizeMaterialAnalysis(patch.analysis) : prev.analysis;
    const nextDocType = patch.docType ?? nextAnalysis.docType ?? prev.docType ?? 'general';
    const updated: StoredLocalMaterial = {
      ...prev,
      title: patch.title !== undefined ? patch.title.trim() || prev.title : prev.title,
      docType: nextDocType,
      moduleTag: patch.moduleTag ?? prev.moduleTag,
      visibility,
      passcodeHash,
      analysis: { ...nextAnalysis, docType: nextDocType },
      updatedAt: Date.now(),
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_META_STORE, 'readwrite');
      tx.objectStore(IDB_META_STORE).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB update failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB update aborted'));
    });

    return sanitizeStoredRecord(updated);
  }

  async deleteMaterial(id: string): Promise<void> {
    const db = await this.openDb();
    if (!db) return this.fallback.deleteMaterial(id);

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([IDB_META_STORE, IDB_BLOB_STORE], 'readwrite');
      tx.objectStore(IDB_META_STORE).delete(id);
      tx.objectStore(IDB_BLOB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB delete aborted'));
    });
  }
}

const LEGACY_V31_FORMATS = new Set<MaterialFormat>(['md', 'pdf', 'docx', 'html', 'txt', 'json']);

/**
 * Zero-dependency Supabase Edge Function adapter (lightweight list + on-demand detail + streamed blobs + Wave 1A capability negotiation).
 */
export class SupabaseMaterialsAdapter implements MaterialsRepository {
  readonly mode = 'cloud' as const;
  private readonly fetchImpl: typeof fetch;
  private readonly baseEndpoint: string;
  private readonly anonKey: string;
  private readonly fileTimeoutMs: number;
  private readonly recordCache = new Map<string, MaterialRecord>();
  private healthCache: CloudHealthInfo | null = null;

  constructor(
    config: CloudBackendConfig,
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
    timeouts?: { fileTimeoutMs?: number }
  ) {
    const valid = validateCloudConfig(config);
    if (!valid.ok) {
      throw new Error(valid.error);
    }
    this.baseEndpoint = `${valid.config.supabaseUrl}/functions/v1/${valid.config.functionName}`;
    this.anonKey = valid.config.supabaseAnonKey;
    this.fetchImpl = fetchImpl;
    this.fileTimeoutMs =
      typeof timeouts?.fileTimeoutMs === 'number' && timeouts.fileTimeoutMs > 0
        ? timeouts.fileTimeoutMs
        : CLOUD_FILE_TIMEOUT_MS;
  }

  getCachedHealth(): CloudHealthInfo | null {
    return this.healthCache;
  }

  supportsFormat(format: MaterialFormat): boolean {
    if (this.healthCache && Array.isArray(this.healthCache.formats)) {
      return this.healthCache.formats.includes(format);
    }
    return LEGACY_V31_FORMATS.has(format);
  }

  async checkHealth(): Promise<CloudHealthInfo | null> {
    try {
      const res = await this.fetchWithTimeout(`${this.baseEndpoint}/health`, {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!res.ok) {
        this.healthCache = null;
        return null;
      }
      const data = (await res.json()) as Partial<CloudHealthInfo>;
      if (!data || data.ok !== true || !Array.isArray(data.formats)) {
        this.healthCache = null;
        return null;
      }
      const info: CloudHealthInfo = {
        ok: true,
        schemaVersion: String(data.schemaVersion || '1a-core'),
        formats: data.formats.filter((f): f is MaterialFormat => typeof f === 'string') as MaterialFormat[],
        inboxEnabled: data.inboxEnabled === true,
        writeMode:
          data.writeMode === 'draining' || data.writeMode === 'frozen' ? data.writeMode : 'open',
        maxFileBytes: typeof data.maxFileBytes === 'number' ? data.maxFileBytes : undefined,
        pepperConfigured: data.pepperConfigured === true,
        legacyPepperActive: data.legacyPepperActive === true,
      };
      this.healthCache = info;
      return info;
    } catch {
      this.healthCache = null;
      return null;
    }
  }

  async verifyAdminToken(adminToken: string): Promise<AdminVerifyResult> {
    const trimmed = adminToken.trim();
    if (!trimmed) {
      return { ok: false, inboxEnabled: false, status: 401, error: 'Missing admin token.' };
    }
    try {
      const res = await this.fetchWithTimeout(`${this.baseEndpoint}/admin/verify`, {
        method: 'GET',
        headers: this.buildHeaders({ adminToken: trimmed }),
      });
      if (res.status !== 200) {
        const msg = await this.parseError(res);
        return { ok: false, inboxEnabled: false, status: res.status, error: msg };
      }
      const payload = (await res.json()) as { ok?: boolean; inboxEnabled?: boolean };
      if (payload.ok !== true) {
        return { ok: false, inboxEnabled: false, status: 401, error: 'Admin verification rejected.' };
      }
      return {
        ok: true,
        inboxEnabled: payload.inboxEnabled === true,
        status: 200,
      };
    } catch (err) {
      return {
        ok: false,
        inboxEnabled: false,
        status: 500,
        error: err instanceof Error ? err.message : 'Admin verification failed.',
      };
    }
  }

  private buildHeaders(
    options?: MaterialQueryOptions,
    extra?: Record<string, string>
  ): Record<string, string> {
    const headers = buildSupabaseApiHeaders(this.anonKey, extra);
    if (options?.passcode?.trim()) {
      headers['x-passcode'] = options.passcode.trim();
    }
    if (options?.adminToken?.trim()) {
      headers['x-admin-token'] = options.adminToken.trim();
    }
    return headers;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number = CLOUD_TIMEOUT_MS
  ): Promise<Response> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    try {
      return await this.fetchImpl(url, controller ? { ...init, signal: controller.signal } : init);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        const secs = Math.round(timeoutMs / 1000);
        throw new Error(`云端请求超时（${secs} 秒），请检查网络连接。 / Cloud request timed out (${secs}s).`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async parseError(res: Response): Promise<string> {
    try {
      const json = (await res.json()) as { error?: string; message?: string };
      if (json.error) return json.error;
      if (json.message) return json.message;
    } catch {
      // ignore non-json error body
    }
    return `云端请求失败（HTTP ${res.status}）。 / Cloud request failed (HTTP ${res.status}).`;
  }

  private hydrateRecord(raw: MaterialRecord, rawTextLoaded: boolean): MaterialRecord {
    const normalizedAnalysis = normalizeMaterialAnalysis(raw.analysis);
    const resolvedDocType = raw.docType ?? normalizedAnalysis.docType;
    return {
      ...raw,
      docType: resolvedDocType,
      mimeType: defaultMimeForFormat(raw.format),
      analysis: { ...normalizedAnalysis, docType: resolvedDocType },
      rawText: typeof raw.rawText === 'string' ? raw.rawText : '',
      rawTextLoaded,
      source: 'cloud',
    };
  }

  async listMaterials(options?: MaterialQueryOptions): Promise<MaterialRecord[]> {
    const res = await this.fetchWithTimeout(`${this.baseEndpoint}/materials?limit=50`, {
      method: 'GET',
      headers: this.buildHeaders(options),
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res));
    }
    const payload = (await res.json()) as { materials?: MaterialRecord[] };
    const list = (payload.materials ?? []).map((item) => {
      const prev = this.recordCache.get(item.id);
      const keepRaw = prev && prev.updatedAt === item.updatedAt && prev.rawTextLoaded;
      const hydrated = this.hydrateRecord(
        keepRaw ? { ...item, rawText: prev.rawText } : item,
        Boolean(keepRaw || (item.rawText && item.rawText.length > 0))
      );
      return hydrated;
    });
    this.recordCache.clear();
    for (const item of list) {
      this.recordCache.set(item.id, item);
    }
    return list;
  }

  async getMaterialDetail(
    id: string,
    options?: MaterialQueryOptions
  ): Promise<MaterialRecord | null> {
    const res = await this.fetchWithTimeout(
      `${this.baseEndpoint}/materials/${encodeURIComponent(id)}`,
      {
        method: 'GET',
        headers: this.buildHeaders(options),
      }
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(await this.parseError(res));
    }
    const payload = (await res.json()) as { material: MaterialRecord };
    const record = this.hydrateRecord(payload.material, true);
    this.recordCache.set(record.id, record);
    return record;
  }

  async getFileBytes(
    id: string,
    options?: MaterialQueryOptions
  ): Promise<MaterialFilePayload | null> {
    let cached = this.recordCache.get(id);
    if (!cached) {
      cached = (await this.getMaterialDetail(id, options)) ?? undefined;
    }

    const timeoutMs = this.fileTimeoutMs;
    const secs = Math.max(1, Math.round(timeoutMs / 1000));
    const timeoutErr = () =>
      new Error(`云端原件下载超时（${secs} 秒），请检查网络连接。 / File download timed out (${secs}s).`);

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let rejectOnTimeout: ((err: Error) => void) | null = null;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      rejectOnTimeout = reject;
    });
    timeoutPromise.catch(() => undefined);
    let activeResponse: Response | null = null;
    let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    timer = setTimeout(() => {
      timedOut = true;
      controller?.abort();
      if (activeReader) {
        void activeReader.cancel().catch(() => undefined);
      } else {
        void activeResponse?.body?.cancel().catch(() => undefined);
      }
      rejectOnTimeout?.(timeoutErr());
    }, timeoutMs);

    try {
      const fetchPromise = this.fetchImpl(
        `${this.baseEndpoint}/materials/${encodeURIComponent(id)}/file`,
        {
          method: 'GET',
          headers: this.buildHeaders(options),
          ...(controller ? { signal: controller.signal } : {}),
        }
      );
      fetchPromise.then(
        (res) => {
          if (timedOut) void res.body?.cancel().catch(() => undefined);
        },
        () => undefined
      );
      const fileRes = await Promise.race([fetchPromise, timeoutPromise]);
      activeResponse = fileRes;
      if (fileRes.status === 404) return null;
      if (!fileRes.ok) {
        const errPromise = this.parseError(fileRes);
        errPromise.catch(() => undefined);
        throw new Error(await Promise.race([errPromise, timeoutPromise]));
      }

      // Stream-read via an owned reader so timeout can genuinely cancel even locked streams
      let bytes: Uint8Array;
      if (fileRes.body && typeof fileRes.body.getReader === 'function') {
        const reader = fileRes.body.getReader();
        activeReader = reader;
        const readAll = (async () => {
          const chunks: Uint8Array[] = [];
          let total = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              total += value.byteLength;
            }
          }
          const out = new Uint8Array(total);
          let offset = 0;
          for (const chunk of chunks) {
            out.set(chunk, offset);
            offset += chunk.byteLength;
          }
          return out;
        })();
        readAll.catch(() => undefined);
        bytes = await Promise.race([readAll, timeoutPromise]);
      } else {
        const bodyPromise = fileRes.arrayBuffer();
        bodyPromise.catch(() => undefined);
        bytes = new Uint8Array(await Promise.race([bodyPromise, timeoutPromise]));
      }

      const canonicalMime = cached
        ? defaultMimeForFormat(cached.format)
        : 'application/octet-stream';
      return {
        bytes,
        mimeType: canonicalMime,
        fileName: cached?.fileName || `${id}.bin`,
      };
    } catch (err) {
      if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
        throw timeoutErr();
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async uploadMaterial(
    input: MaterialUploadInput,
    options?: { adminToken?: string }
  ): Promise<MaterialRecord> {
    if (!this.supportsFormat(input.format)) {
      throw new Error(
        `当前连接的云端为 v3.1 后端，暂未启用 .${input.format} 云端同步（待 Wave 1A 云端迁移上线）。请切换回本地离线模式保存与阅读。 / Connected cloud backend is v3.1 and does not yet support .${input.format} sync. Save locally in offline mode instead.`
      );
    }
    const token = options?.adminToken?.trim();
    if (!token) {
      throw new Error('云端发布需要输入作者管理口令（Admin Token）。 / Admin token required for cloud upload.');
    }
    if (input.visibility === 'private') {
      assertValidPrivatePasscode(input.passcode);
    }

    const canonicalMime = defaultMimeForFormat(input.format);
    const form = new FormData();
    const copy = new Uint8Array(input.bytes.byteLength);
    copy.set(input.bytes);
    const blob = new Blob([copy.buffer], { type: canonicalMime });
    form.append('file', blob, input.fileName);
    form.append(
      'metadata',
      JSON.stringify({
        title: input.title,
        fileName: input.fileName,
        format: input.format,
        docType: input.docType ?? input.analysis.docType,
        moduleTag: input.moduleTag,
        visibility: input.visibility,
        passcode: input.passcode,
        analysis: input.analysis,
        rawText: input.rawText,
      })
    );

    const res = await this.fetchWithTimeout(`${this.baseEndpoint}/materials`, {
      method: 'POST',
      headers: this.buildHeaders({ adminToken: token }),
      body: form,
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res));
    }
    const payload = (await res.json()) as { material: MaterialRecord };
    const record = this.hydrateRecord(payload.material, true);
    this.recordCache.set(record.id, record);
    return record;
  }

  async updateMaterial(
    id: string,
    patch: MaterialUpdatePatch,
    options?: { adminToken?: string }
  ): Promise<MaterialRecord> {
    const token = options?.adminToken?.trim();
    if (!token) {
      throw new Error('修改云端资料需要作者管理口令。 / Admin token required.');
    }
    const res = await this.fetchWithTimeout(
      `${this.baseEndpoint}/materials/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: this.buildHeaders({ adminToken: token }, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      }
    );
    if (!res.ok) {
      throw new Error(await this.parseError(res));
    }
    const payload = (await res.json()) as { material: MaterialRecord };
    const record = this.hydrateRecord(payload.material, true);
    this.recordCache.set(record.id, record);
    return record;
  }

  async deleteMaterial(id: string, options?: { adminToken?: string }): Promise<void> {
    const token = options?.adminToken?.trim();
    if (!token) {
      throw new Error('删除云端资料需要作者管理口令。 / Admin token required.');
    }
    const res = await this.fetchWithTimeout(
      `${this.baseEndpoint}/materials/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: this.buildHeaders({ adminToken: token }),
      }
    );
    if (!res.ok) {
      throw new Error(await this.parseError(res));
    }
    this.recordCache.delete(id);
  }

  async analyzeWithCloudAi(
    payload: CloudAiAnalyzeRequest,
    options?: { adminToken?: string }
  ): Promise<CloudAiAnalyzeResult> {
    const token = options?.adminToken?.trim();
    if (!token) {
      return {
        ok: false,
        aiAvailable: false,
        fallback: true,
        message:
          '云端 AI 深度拆解仅限作者管理口令（Admin Token）使用，当前保留本地零费用确定性解析。 / Cloud AI analysis requires an Admin Token; keeping local zero-cost deterministic analysis.',
      };
    }

    try {
      const res = await this.fetchWithTimeout(`${this.baseEndpoint}/materials/analyze-ai`, {
        method: 'POST',
        headers: this.buildHeaders({ adminToken: token }, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: payload.title.slice(0, 140),
          docType: payload.docType,
          text: payload.text.slice(0, 24_000),
        }),
      });
      if (!res.ok) {
        const msg = await this.parseError(res);
        return { ok: false, aiAvailable: false, fallback: true, message: msg };
      }
      const data = (await res.json()) as {
        ok?: boolean;
        aiAvailable?: boolean;
        fallback?: boolean;
        analysis?: unknown;
        message?: string;
      };
      if (!data.ok || !data.analysis) {
        return {
          ok: false,
          aiAvailable: Boolean(data.aiAvailable),
          fallback: true,
          message:
            data.message ||
            '云端未配置 AI Key，已自动降级为纯前端零费用解析（不阻塞发布）。 / Cloud AI key is not configured; automatically fell back to zero-cost local analysis.',
        };
      }
      return {
        ok: true,
        aiAvailable: true,
        analysis: {
          ...normalizeMaterialAnalysis(data.analysis),
          docType: payload.docType,
          aiEnhanced: true,
        },
      };
    } catch (err) {
      return {
        ok: false,
        aiAvailable: false,
        fallback: true,
        message:
          err instanceof Error
            ? `${err.message}（已保留本地确定性解析） / ${err.message} (local deterministic analysis preserved)`
            : '云端 AI 请求异常，已降级保留本地解析。 / Cloud AI request failed; fell back to local analysis.',
      };
    }
  }
}

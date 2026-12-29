import type { ModuleId } from './types';

export type MaterialFormat = 'md' | 'pdf' | 'docx' | 'html' | 'txt';
export type MaterialVisibility = 'public' | 'private';
export type MaterialModuleTag = ModuleId | 'general';

export const MIN_PASSCODE_LENGTH = 8;

export interface MaterialHeading {
  level: 1 | 2 | 3 | 4;
  text: string;
  anchor: string;
}

export interface MaterialGlossaryItem {
  termZh: string;
  termEn: string;
  definition: string;
}

export interface MaterialFlashcardDraft {
  q: string;
  a: string;
}

export interface MaterialAnalysis {
  summary: string;
  charCount: number;
  wordCount: number;
  estimatedReadMinutes: number;
  bilingualRatio: number;
  suggestedModule: MaterialModuleTag;
  outline: MaterialHeading[];
  keyPoints: string[];
  formulas: string[];
  pitfalls: string[];
  glossary: MaterialGlossaryItem[];
  flashcardDrafts: MaterialFlashcardDraft[];
  extractionWarning?: string;
}

export interface MaterialRecord {
  id: string;
  title: string;
  fileName: string;
  format: MaterialFormat;
  mimeType: string;
  sizeBytes: number;
  moduleTag: MaterialModuleTag;
  visibility: MaterialVisibility;
  analysis: MaterialAnalysis;
  rawText: string;
  rawTextLoaded?: boolean;
  createdAt: number;
  updatedAt: number;
  source: 'cloud' | 'local';
  hasFileBlob: boolean;
}

export interface MaterialUploadInput {
  title: string;
  fileName: string;
  format: MaterialFormat;
  mimeType: string;
  bytes: Uint8Array;
  moduleTag: MaterialModuleTag;
  visibility: MaterialVisibility;
  passcode?: string;
  analysis: MaterialAnalysis;
  rawText: string;
}

export interface MaterialUpdatePatch {
  title?: string;
  moduleTag?: MaterialModuleTag;
  visibility?: MaterialVisibility;
  passcode?: string;
  analysis?: MaterialAnalysis;
}

export interface MaterialQueryOptions {
  passcode?: string;
  adminToken?: string;
}

export interface MaterialFilePayload {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}

export interface CloudBackendConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  functionName: string;
}

export interface MaterialsRepository {
  readonly mode: 'cloud' | 'local';
  listMaterials(options?: MaterialQueryOptions): Promise<MaterialRecord[]>;
  getMaterialDetail?(id: string, options?: MaterialQueryOptions): Promise<MaterialRecord | null>;
  getFileBytes(id: string, options?: MaterialQueryOptions): Promise<MaterialFilePayload | null>;
  uploadMaterial(
    input: MaterialUploadInput,
    options?: { adminToken?: string }
  ): Promise<MaterialRecord>;
  updateMaterial(
    id: string,
    patch: MaterialUpdatePatch,
    options?: { adminToken?: string }
  ): Promise<MaterialRecord>;
  deleteMaterial(id: string, options?: { adminToken?: string }): Promise<void>;
}

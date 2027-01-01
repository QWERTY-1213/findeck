import type {
  Flashcard,
  KnowledgePoint,
  ModuleId,
  ModuleMeta,
  QuizQuestion,
  SpineNode,
} from './types';

export const COURSE_PACK_V2_SCHEMA = 'findeck-course/v2' as const;
export const COURSE_PACK_V2_TAG = 'findeck-course/v2' as const;

export type DocumentType = 'course' | 'policy' | 'general';
export type CatalogSectionId =
  | 'course'
  | 'academics'
  | 'awards'
  | 'second_class'
  | 'general';
export type MaterialFormat =
  | 'md'
  | 'pdf'
  | 'docx'
  | 'pptx'
  | 'doc'
  | 'ppt'
  | 'html'
  | 'txt'
  | 'json';
export type MaterialParseStatus = 'parsed' | 'legacy_binary' | 'parse_failed';
export type MaterialIndexingPolicy = 'indexable' | 'skip';
export type MaterialVisibility = 'public' | 'private';
export type MaterialModuleTag = ModuleId | 'general';
export type MaterialSource = 'builtin' | 'cloud' | 'local';

export interface PptxSlideRecord {
  index: number;
  anchor: string;
  title: string;
  bullets: Array<{ level: number; text: string }>;
  tables: string[][][];
  notes: string;
  hidden: boolean;
  hasText: boolean;
}

export interface PptxDeckMeta {
  slideCount: number;
  aspectRatio: number;
  aspectLabel: string;
  hasMedia: boolean;
  hiddenCount: number;
}

export const MIN_PASSCODE_LENGTH = 8;
export const MAX_MATERIAL_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const SANDBOX_HTML_CSP =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\';">';

const DOCX_MIME_VALUE = [
  'application/vnd.openxmlformats-officedocument.wordprocessingml.',
  'doc',
  'ument',
].join('');

const PPTX_MIME_VALUE = [
  'application/vnd.openxmlformats-officedocument.presentationml.',
  'presentation',
].join('');

export const MATERIAL_FORMAT_MIME: Readonly<Record<MaterialFormat, string>> = {
  md: 'text/markdown',
  txt: 'text/plain',
  pdf: 'application/pdf',
  docx: DOCX_MIME_VALUE,
  pptx: PPTX_MIME_VALUE,
  doc: 'application/msword',
  ppt: 'application/vnd.ms-powerpoint',
  html: 'text/html',
  json: 'application/json',
};

export function defaultMimeForFormat(format: MaterialFormat): string {
  return MATERIAL_FORMAT_MIME[format];
}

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

export interface CoursePackQuizItem {
  id: string;
  question: string;
  options: [string, string, string, string];
  answerIndex: 0 | 1 | 2 | 3;
  explanation: string;
  trapNote?: string;
}

export interface PolicyScope {
  audience: string;
  effectiveDate: string;
  issuingBody: string;
  summary: string;
}

export interface PolicyRedLine {
  id: string;
  severity: 'must-not' | 'must';
  title: string;
  detail: string;
  consequence: string;
  clauseRef: string;
  clauseAnchor?: string;
}

export interface PolicyDecisionRule {
  id: string;
  scenario: string;
  condition: string;
  outcome: string;
  eligibilityTag: 'eligible' | 'conditional' | 'ineligible';
  exceptions?: string;
  clauseRef: string;
  clauseAnchor?: string;
}

export interface PolicyProcedureStep {
  step: number;
  title: string;
  actor: string;
  deadline: string;
  action: string;
  clauseRef?: string;
  clauseAnchor?: string;
}

export interface PolicyChecklistItem {
  id: string;
  label: string;
  required: boolean;
  note?: string;
  clauseRef?: string;
}

export interface PolicyFaqItem {
  id: string;
  question: string;
  answer: string;
  trapWarning?: string;
  clauseRef?: string;
  clauseAnchor?: string;
}

export interface PolicyClauseItem {
  id: string;
  clauseNo: string;
  chapter: string;
  title: string;
  body: string;
}

export interface PolicyAnalysis {
  scope: PolicyScope;
  redLines: PolicyRedLine[];
  decisionRules: PolicyDecisionRule[];
  procedures: PolicyProcedureStep[];
  checklist: PolicyChecklistItem[];
  faqs: PolicyFaqItem[];
  clauses?: PolicyClauseItem[];
}

export interface CoursePackDataV2 {
  slug: string;
  titleZh: string;
  titleEn: string;
  groupZh: string;
  groupEn: string;
  summaryZh: string;
  summaryEn: string;
  bilingual: boolean;
  modules: ModuleMeta[];
  spine: SpineNode[];
  knowledgePoints: KnowledgePoint[];
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
}

export interface FinDeckCoursePackV2 {
  schema: typeof COURSE_PACK_V2_SCHEMA;
  slug: string;
  titleZh: string;
  titleEn?: string;
  groupZh: string;
  groupEn?: string;
  summaryZh: string;
  summaryEn?: string;
  bilingual?: boolean;
  visibility?: MaterialVisibility;
  tags?: string[];
  modules: ModuleMeta[];
  spine: SpineNode[];
  knowledgePoints: KnowledgePoint[];
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
}

export interface MaterialTranslationQuizItem {
  question: string;
  options: [string, string, string, string];
  explanation: string;
  trapNote?: string;
}

/**
 * Pre-baked or on-device generated English translation layer for a MaterialRecord.
 * Stored inside `.findeck.json` (`analysis.i18nEn`) so any device (including iOS Safari / WeChat)
 * renders instant 0ms EN & Bilingual views with zero runtime model downloads.
 */
export interface MaterialTranslationPack {
  title?: string;
  summary?: string;
  outline?: string[];
  keyPoints?: string[];
  pitfalls?: string[];
  glossaryDefinitions?: string[];
  flashcardDrafts?: MaterialFlashcardDraft[];
  courseQuizzes?: MaterialTranslationQuizItem[];
  policy?: PolicyAnalysis;
  engine?: string;
  generatedAt?: number;
}

export interface MaterialAnalysis {
  docType: DocumentType;
  catalogSection?: CatalogSectionId;
  catalogGroup?: string;
  domainLabel?: string;
  tags?: string[];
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
  policy?: PolicyAnalysis;
  courseQuizzes?: CoursePackQuizItem[];
  coursePack?: CoursePackDataV2;
  pptxMeta?: PptxDeckMeta;
  /** Optional pre-baked English translation pack for instant EN / Bilingual rendering. */
  i18nEn?: MaterialTranslationPack;
  aiEnhanced?: boolean;
  extractionWarning?: string;
}

export interface FinDeckDocumentPackV1 {
  schema: 'findeck-pack/v1';
  docType: DocumentType;
  title: string;
  catalogSection?: CatalogSectionId;
  catalogGroup?: string;
  domainLabel?: string;
  moduleTag?: MaterialModuleTag;
  visibility?: MaterialVisibility;
  tags?: string[];
  summary: string;
  outline?: MaterialHeading[];
  keyPoints?: string[];
  formulas?: string[];
  pitfalls?: string[];
  glossary?: MaterialGlossaryItem[];
  flashcardDrafts?: MaterialFlashcardDraft[];
  courseQuizzes?: CoursePackQuizItem[];
  policy?: PolicyAnalysis;
  i18nEn?: MaterialTranslationPack;
  rawText?: string;
}

export interface MaterialRecord {
  id: string;
  title: string;
  fileName: string;
  format: MaterialFormat;
  parseStatus?: MaterialParseStatus;
  indexingPolicy?: MaterialIndexingPolicy;
  mimeType: string;
  sizeBytes: number;
  docType: DocumentType;
  moduleTag: MaterialModuleTag;
  visibility: MaterialVisibility;
  analysis: MaterialAnalysis;
  rawText: string;
  rawTextLoaded?: boolean;
  createdAt: number;
  updatedAt: number;
  source: MaterialSource;
  hasFileBlob: boolean;
}

export interface MaterialUploadInput {
  title: string;
  fileName: string;
  format: MaterialFormat;
  parseStatus?: MaterialParseStatus;
  indexingPolicy?: MaterialIndexingPolicy;
  mimeType: string;
  bytes: Uint8Array;
  docType?: DocumentType;
  moduleTag: MaterialModuleTag;
  visibility: MaterialVisibility;
  passcode?: string;
  analysis: MaterialAnalysis;
  rawText: string;
}

export interface MaterialUpdatePatch {
  title?: string;
  docType?: DocumentType;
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

export interface CloudHealthInfo {
  ok: boolean;
  schemaVersion: '1a-core' | '1a-inbox' | string;
  formats: MaterialFormat[];
  inboxEnabled: boolean;
  writeMode: 'open' | 'draining' | 'frozen';
  maxFileBytes?: number;
  pepperConfigured?: boolean;
  legacyPepperActive?: boolean;
}

export interface AdminVerifyResult {
  ok: boolean;
  inboxEnabled: boolean;
  status: number;
  error?: string;
}

export interface CloudAiAnalyzeRequest {
  title: string;
  docType: DocumentType;
  text: string;
}

export interface CloudAiAnalyzeResult {
  ok: boolean;
  aiAvailable: boolean;
  fallback?: boolean;
  analysis?: MaterialAnalysis;
  message?: string;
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
  analyzeWithCloudAi?(
    payload: CloudAiAnalyzeRequest,
    options?: { adminToken?: string }
  ): Promise<CloudAiAnalyzeResult>;
  checkHealth?(): Promise<CloudHealthInfo | null>;
  verifyAdminToken?(adminToken: string): Promise<AdminVerifyResult>;
  supportsFormat?(format: MaterialFormat): boolean;
}

import { extractTables as extractDocumentTables } from '../../script/document-extractor';
import type { DocumentTable } from '../../script/document-extractor';
export { DocumentExtractorUnavailable } from '../../script/document-extractor';
export type { DocumentTable } from '../../script/document-extractor';

type Cell = string | number | boolean | null;

export function extractTables(file: Buffer, format: 'xlsx' | 'pdf'): Promise<DocumentTable[]> {
  return extractDocumentTables(file, format);
}

export function text(value: Cell | undefined): string | null {
  return value == null ? null : String(value).trim() || null;
}

export function required(value: Cell | undefined, field: string): string {
  const result = text(value);
  if (!result) throw new Error(`${field} 값이 없습니다.`);
  return result;
}

export function numeric(value: Cell | undefined, field: string): number {
  const raw = required(value, field);
  if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw))) {
    throw new Error(`${field} 숫자 형식이 올바르지 않습니다.`);
  }
  return Number(raw);
}

export function flag(value: Cell | undefined, field: string): boolean | null {
  const raw = text(value)?.toUpperCase();
  if (!raw) return null;
  if (raw === 'Y') return true;
  if (raw === 'N') return false;
  throw new Error(`${field} 값은 Y 또는 N이어야 합니다.`);
}

export function headerLabel(value: Cell | undefined): string | undefined {
  return text(value)?.replace(/\s+/g, '');
}

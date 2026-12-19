import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { MaterialListData, MaterialListQuery, MaterialListItem } from '../../shared/api';
import {
  MATERIAL_CATEGORIES,
  type Material,
  type MaterialCategory,
} from '../../shared/domain';
import { businessRuleError, notFoundError, validationError } from '../errors';
import type { ServiceContext } from './context';
import {
  assertId,
  validateEnum,
  validateOptionalText,
  validateRequiredText,
} from './validation';

export const MAX_MATERIAL_SIZE_BYTES = 10 * 1024 * 1024;

const ALLOWED_FILE_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
};

export interface MaterialRecord extends Material {
  storedFileName: string;
}

export interface MaterialCreateInput {
  fileName: unknown;
  name?: unknown;
  category?: unknown;
  customerId?: unknown;
  remark?: unknown;
}

interface MaterialRow {
  id: number;
  account_id: number;
  customer_id: number | null;
  name: string;
  category: MaterialCategory;
  original_file_name: string;
  stored_file_name: string;
  mime_type: string;
  size_bytes: number;
  remark: string;
  created_at: string;
  updated_at: string;
  customer_name?: string | null;
}

function mapMaterial(row: MaterialRow): MaterialListItem {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    customerId: row.customer_id === null ? null : Number(row.customer_id),
    name: row.name,
    category: row.category,
    originalFileName: row.original_file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    remark: row.remark,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    customerName: row.customer_name ?? null,
  };
}

function mapMaterialRecord(row: MaterialRow): MaterialRecord {
  return {
    ...mapMaterial(row),
    storedFileName: row.stored_file_name,
  };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function validateOriginalFileName(raw: unknown): {
  originalFileName: string;
  extension: string;
  mimeType: string;
} {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw validationError('fileName', '文件名不能为空');
  }
  const baseName = raw.trim().split(/[\\/]/).pop() ?? '';
  if (baseName === '') {
    throw validationError('fileName', '文件名不能为空');
  }
  if (baseName.length > 255) {
    throw validationError('fileName', '文件名不能超过 255 个字符');
  }
  if (
    Array.from(baseName).some((ch) => {
      const code = ch.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  ) {
    throw validationError('fileName', '文件名包含非法字符');
  }
  const extension = extname(baseName).toLowerCase();
  const mimeType = ALLOWED_FILE_TYPES[extension];
  if (mimeType === undefined) {
    throw validationError(
      'fileName',
      '仅支持 PDF、图片、Word/Excel/PPT、TXT、CSV 或 ZIP 文件',
    );
  }
  return { originalFileName: baseName, extension, mimeType };
}

function resolveCustomerId(
  ctx: ServiceContext,
  accountId: number,
  raw: unknown,
): number | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const customerId = assertId('customerId', raw, '客户 ID');
  const row = ctx.db
    .prepare('SELECT archived_at FROM customers WHERE id = ? AND account_id = ?')
    .get(customerId, accountId) as unknown as { archived_at: string | null } | undefined;
  if (row === undefined) {
    throw notFoundError('客户不存在');
  }
  if (row.archived_at !== null) {
    throw businessRuleError('CUSTOMER_ARCHIVED', '客户已归档，不能关联资料');
  }
  return customerId;
}

export function getMaterialFilePath(record: MaterialRecord, uploadDir: string): string {
  return join(uploadDir, record.storedFileName);
}

export function getMaterialForDownload(
  ctx: ServiceContext,
  accountId: number,
  materialId: number,
): MaterialRecord {
  const account = assertId('accountId', accountId, '账号 ID');
  const id = assertId('materialId', materialId, '资料 ID');
  const row = ctx.db
    .prepare('SELECT * FROM materials WHERE id = ? AND account_id = ?')
    .get(id, account) as unknown as MaterialRow | undefined;
  if (row === undefined) {
    throw notFoundError('资料不存在');
  }
  return mapMaterialRecord(row);
}

export function createMaterial(
  ctx: ServiceContext,
  accountId: number,
  input: MaterialCreateInput,
  fileBuffer: Buffer,
  uploadDir: string,
): MaterialListItem {
  const account = assertId('accountId', accountId, '账号 ID');
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw validationError('file', '请选择要上传的文件');
  }
  if (fileBuffer.length > MAX_MATERIAL_SIZE_BYTES) {
    throw validationError('file', '文件大小不能超过 10MB');
  }
  const { originalFileName, extension, mimeType } = validateOriginalFileName(input.fileName);
  const category = validateEnum(
    'category',
    input.category ?? 'other',
    MATERIAL_CATEGORIES,
    '资料类别',
  );
  const defaultName = originalFileName.slice(0, Math.max(1, originalFileName.length - extension.length));
  const nameCandidate =
    typeof input.name === 'string' && input.name.trim() !== ''
      ? input.name
      : defaultName.trim() === ''
        ? originalFileName
        : defaultName;
  const name = validateRequiredText(
    'name',
    nameCandidate.length > 100 ? nameCandidate.slice(0, 100) : nameCandidate,
    100,
    '资料名称',
  );
  const remark = validateOptionalText('remark', input.remark, 500, '备注');
  const customerId = resolveCustomerId(ctx, account, input.customerId);
  const storedFileName = `${randomUUID()}${extension}`;
  const filePath = join(uploadDir, storedFileName);
  const now = ctx.clock.now().toISOString();

  mkdirSync(uploadDir, { recursive: true });
  writeFileSync(filePath, fileBuffer);
  try {
    const result = ctx.db
      .prepare(
        `INSERT INTO materials
          (account_id, customer_id, name, category, original_file_name, stored_file_name,
           mime_type, size_bytes, remark, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        account,
        customerId,
        name,
        category,
        originalFileName,
        storedFileName,
        mimeType,
        fileBuffer.length,
        remark,
        now,
        now,
      );
    const id = Number(result.lastInsertRowid);
    const row = ctx.db
      .prepare(
        `SELECT m.*, c.name AS customer_name
         FROM materials m
         LEFT JOIN customers c ON c.id = m.customer_id AND c.account_id = m.account_id
         WHERE m.id = ? AND m.account_id = ?`,
      )
      .get(id, account) as unknown as MaterialRow;
    return mapMaterial(row);
  } catch (error) {
    rmSync(filePath, { force: true });
    throw error;
  }
}

export function listMaterials(
  ctx: ServiceContext,
  accountId: number,
  query: MaterialListQuery = {},
): MaterialListData {
  const account = assertId('accountId', accountId, '账号 ID');
  const keyword = validateOptionalText('keyword', query.keyword, 100, '关键词');
  const category =
    query.category === undefined
      ? undefined
      : validateEnum('category', query.category, MATERIAL_CATEGORIES, '资料类别');
  const customerId =
    query.customerId === undefined
      ? undefined
      : assertId('customerId', query.customerId, '客户 ID');
  const page = query.page === undefined ? 1 : query.page;
  if (!Number.isSafeInteger(page) || page < 1) {
    throw validationError('page', '页码不合法');
  }
  const pageSize = query.pageSize === undefined ? 20 : query.pageSize;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw validationError('pageSize', '每页条数必须为 1-100 的整数');
  }

  const clauses = ['m.account_id = ?'];
  const params: Array<string | number> = [account];
  if (category !== undefined) {
    clauses.push('m.category = ?');
    params.push(category);
  }
  if (customerId !== undefined) {
    clauses.push('m.customer_id = ?');
    params.push(customerId);
  }
  if (keyword !== '') {
    const pattern = `%${escapeLikePattern(keyword)}%`;
    clauses.push(
      "(m.name LIKE ? ESCAPE '\\' OR m.original_file_name LIKE ? ESCAPE '\\' OR m.remark LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern, pattern);
  }
  const whereSql = clauses.join(' AND ');
  const fromSql = `FROM materials m
    LEFT JOIN customers c ON c.id = m.customer_id AND c.account_id = m.account_id`;
  const offset = (page - 1) * pageSize;

  const rows = ctx.db
    .prepare(
      `SELECT m.*, c.name AS customer_name
       ${fromSql}
       WHERE ${whereSql}
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, offset) as unknown as MaterialRow[];
  const totalRow = ctx.db
    .prepare(`SELECT COUNT(*) AS total ${fromSql} WHERE ${whereSql}`)
    .get(...params) as unknown as { total: number };

  return {
    items: rows.map(mapMaterial),
    total: Number(totalRow.total),
    page,
    pageSize,
  };
}

export function deleteMaterial(
  ctx: ServiceContext,
  accountId: number,
  materialId: number,
  uploadDir: string,
): void {
  const record = getMaterialForDownload(ctx, accountId, materialId);
  rmSync(getMaterialFilePath(record, uploadDir), { force: true });
  ctx.db
    .prepare('DELETE FROM materials WHERE id = ? AND account_id = ?')
    .run(record.id, record.accountId);
}

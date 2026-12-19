import type { FastifyInstance } from 'fastify';
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { ok, type MaterialListQuery } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import { notFoundError, validationError } from '../errors';
import type { ServiceContext } from '../services/context';
import {
  MAX_MATERIAL_SIZE_BYTES,
  createMaterial,
  deleteMaterial,
  getMaterialFilePath,
  getMaterialForDownload,
  listMaterials,
} from '../services/materials';
import {
  asObjectBody,
  parseIdParam,
  parseOptionalIntegerQuery,
  parseOptionalStringQuery,
} from './params';

export interface MaterialRouteOptions {
  ctx: ServiceContext;
  uploadDir: string;
}

function getMaterialIdParam(params: unknown): number {
  return parseIdParam('materialId', asObjectBody(params).id, '资料 ID');
}

function parseMaterialListQuery(raw: Record<string, unknown>): MaterialListQuery {
  const query: MaterialListQuery = {};
  const keyword = parseOptionalStringQuery('keyword', raw.keyword);
  if (keyword !== undefined) query.keyword = keyword;
  const category = parseOptionalStringQuery('category', raw.category);
  if (category !== undefined) query.category = category as MaterialListQuery['category'];
  const customerId = parseOptionalIntegerQuery('customerId', raw.customerId, '客户 ID');
  if (customerId !== undefined) query.customerId = customerId;
  const page = parseOptionalIntegerQuery('page', raw.page, '页码');
  if (page !== undefined) query.page = page;
  const pageSize = parseOptionalIntegerQuery('pageSize', raw.pageSize, '每页条数');
  if (pageSize !== undefined) query.pageSize = pageSize;
  return query;
}

export function registerMaterialRoutes(
  app: FastifyInstance,
  options: MaterialRouteOptions,
): void {
  const { ctx, uploadDir } = options;

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });

  app.get('/api/materials', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const query = parseMaterialListQuery(asObjectBody(request.query));
    const data = listMaterials(ctx, session.account.id, query);
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.post(
    '/api/materials',
    { bodyLimit: MAX_MATERIAL_SIZE_BYTES + 1024 },
    async (request) => {
      const session = requireAuth(ctx, request);
      const raw = asObjectBody(request.query);
      const body = request.body;
      if (!Buffer.isBuffer(body)) {
        throw validationError('file', '请选择要上传的文件');
      }
      if (body.length > MAX_MATERIAL_SIZE_BYTES) {
        throw validationError('file', '文件大小不能超过 10MB');
      }
      const fileName = parseOptionalStringQuery('fileName', raw.fileName);
      const name = parseOptionalStringQuery('name', raw.name);
      const category = parseOptionalStringQuery('category', raw.category);
      const remark = parseOptionalStringQuery('remark', raw.remark);
      const customerId = parseOptionalIntegerQuery('customerId', raw.customerId, '客户 ID');
      const created = createMaterial(
        ctx,
        session.account.id,
        {
          fileName: fileName ?? '',
          name,
          category: category ?? 'other',
          customerId: customerId ?? null,
          remark,
        },
        body,
        uploadDir,
      );
      return ok(created);
    },
  );

  app.get('/api/materials/:id/download', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const materialId = getMaterialIdParam(request.params);
    const record = getMaterialForDownload(ctx, session.account.id, materialId);
    const filePath = getMaterialFilePath(record, uploadDir);
    if (!existsSync(filePath)) {
      throw notFoundError('资料文件不存在或已被清理');
    }
    const extension = extname(record.storedFileName);
    const fallbackName = `material-${record.id}${extension}`;
    reply.header('Content-Type', record.mimeType);
    reply.header(
      'Content-Disposition',
      `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(record.originalFileName)}`,
    );
    reply.header('Cache-Control', 'private, no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    return reply.send(readFileSync(filePath));
  });

  app.delete('/api/materials/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const materialId = getMaterialIdParam(request.params);
    deleteMaterial(ctx, session.account.id, materialId, uploadDir);
    return ok({ deleted: true as const });
  });
}

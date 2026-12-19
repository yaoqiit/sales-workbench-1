import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ApiResponse, HealthData } from '../../shared/api';
import { createFixedClock } from '../../shared/date';
import { buildApp } from '../app';
import { openDatabase } from '../db/connection';
import { AppError } from '../errors';

describe('Fastify 应用骨架', () => {
  it('GET /api/health 返回统一成功结构', async () => {
    const db = openDatabase(':memory:');
    const app = await buildApp({
      db,
      clock: createFixedClock('2026-12-18T02:00:00.000Z'),
      clientDistDir: null,
    });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/health' });
      expect(response.statusCode).toBe(200);
      const body = response.json() as ApiResponse<HealthData>;
      expect(body).toEqual({
        ok: true,
        data: {
          status: 'ok',
          service: 'sales-workbench',
          database: 'ok',
          serverTime: '2026-12-18T02:00:00.000Z',
        },
      });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('访问不存在的接口返回统一 404 结构', async () => {
    const db = openDatabase(':memory:');
    const app = await buildApp({ db, clientDistDir: null });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/not-exists' });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({
        ok: false,
        error: { code: 'NOT_FOUND', message: '资源不存在' },
      });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('业务错误 AppError 映射为对应状态码和错误结构', async () => {
    const db = openDatabase(':memory:');
    const app = await buildApp({ db, clientDistDir: null });
    app.get('/api/test/conflict', async () => {
      throw new AppError(409, 'CONFLICT', '数据冲突', { field: 'name' });
    });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/test/conflict' });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({
        ok: false,
        error: { code: 'CONFLICT', message: '数据冲突', details: { field: 'name' } },
      });
    } finally {
      await app.close();
      db.close();
    }
  });

  it('未知异常返回 500 且不泄露内部错误细节', async () => {
    const db = openDatabase(':memory:');
    const app = await buildApp({ db, clientDistDir: null });
    app.get('/api/test/boom', async () => {
      throw new Error('内部敏感细节');
    });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/test/boom' });
      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' },
      });
      expect(response.body).not.toContain('内部敏感细节');
    } finally {
      await app.close();
      db.close();
    }
  });

  it('前端静态目录存在时，非接口 GET 页面请求回退到 index.html', async () => {
    const clientDir = mkdtempSync(join(tmpdir(), 'sales-workbench-client-'));
    writeFileSync(join(clientDir, 'index.html'), '<!doctype html><div id="root"></div>');
    const db = openDatabase(':memory:');
    const app = await buildApp({ db, clientDistDir: clientDir });
    try {
      const page = await app.inject({
        method: 'GET',
        url: '/customers',
        headers: { accept: 'text/html' },
      });
      expect(page.statusCode).toBe(200);
      expect(page.headers['content-type']).toContain('text/html');
      expect(page.body).toContain('<div id="root"></div>');

      const api = await app.inject({
        method: 'GET',
        url: '/api/not-exists',
        headers: { accept: 'text/html' },
      });
      expect(api.statusCode).toBe(404);
      expect(api.json()).toEqual({
        ok: false,
        error: { code: 'NOT_FOUND', message: '资源不存在' },
      });
    } finally {
      await app.close();
      db.close();
      rmSync(clientDir, { recursive: true, force: true });
    }
  });
});

import { resolve } from 'node:path';
import { buildApp } from './app';
import { openDatabase } from './db/connection';
import { migrations } from './db/migrations';
import { runMigrations } from './db/migrator';

const HOST = process.env.HOST ?? '127.0.0.1';
const DEFAULT_PORT = 3000;
const AUTO_LOGIN = process.env.AUTO_LOGIN === '1' || process.env.AUTO_LOGIN === 'true';

function resolvePort(): number {
  const raw = process.env.PORT;
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_PORT;
  }
  const port = Number.parseInt(raw, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT 必须是 1-65535 的整数');
  }
  return port;
}

async function main(): Promise<void> {
  const port = resolvePort();
  const dbPath = resolve(process.cwd(), 'data', 'sales-workbench.sqlite');
  const db = openDatabase(dbPath);
  try {
    const migrationResult = runMigrations(db, migrations);
    const app = await buildApp({ db, autoLogin: AUTO_LOGIN });

    let closing = false;
    const shutdown = async (signal: string): Promise<void> => {
      if (closing) return;
      closing = true;
      console.log(`收到 ${signal}，正在关闭服务...`);
      await app.close();
      db.close();
    };
    process.once('SIGINT', () => {
      void shutdown('SIGINT');
    });
    process.once('SIGTERM', () => {
      void shutdown('SIGTERM');
    });

    await app.listen({ host: HOST, port });
    console.log(
      `销售人员个人工作台已启动：http://${HOST}:${port}（数据库版本 ${migrationResult.currentVersion}）`,
    );
  } catch (error) {
    try {
      db.close();
    } catch {
      // 忽略关闭异常，保留原始错误
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error('服务启动失败：', error);
  process.exitCode = 1;
});

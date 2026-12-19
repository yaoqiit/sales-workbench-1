# 销售人员个人工作台

一个本地优先的销售人员工作台，覆盖客户、跟进、成交回款、费用与资料管理。前端为 React + Ant Design，后端为 Fastify，数据存储在本地 SQLite（Node 内置 `node:sqlite`），不依赖外部数据库服务。

线上演示：`https://demo.yaoqiit.cn`（已开启免登录）

## 功能

| 模块 | 路由 | 说明 |
| --- | --- | --- |
| 工作总览 | `/` | 待办与提醒（今日跟进、逾期跟进、回款提醒、待报销）、本月概览、快捷入口 |
| 客户管理 | `/customers` | 客户列表、筛选排序、新建/编辑/归档/恢复、标签、重复检测、客户详情 |
| 成交回款 | `/deals` | 成交单、回款计划与记录、回款进度、作废/恢复、关联费用 |
| 费用管理 | `/expenses` | 费用记录、筛选、汇总（总额/已归属/未归属/待报销）、归属与报销状态 |
| 资料中心 | `/materials` | 资料上传（点击/拖拽）、类别、关联客户、备注、筛选、下载、删除 |
| 数据统计 | `/stats` | 月度统计报表、指标与应收应付分布 |

客户详情页包含：基础信息、联系人、关键指标、跟进记录、最近跟进动态、成交与回款、费用记录等页签。

资料上传支持 PDF、图片、Word/Excel/PPT、TXT、CSV、ZIP，单个文件不超过 10MB，文件保存在本机 `data/uploads`。

## 技术栈

- 前端：React 19、TypeScript、Vite、Ant Design 6、React Router 7
- 后端：Fastify 5、Node 内置 `node:sqlite`（`DatabaseSync`）、原生 SQL 迁移
- 测试：Vitest、@testing-library/react、jsdom
- 代码规范：oxlint、Prettier

## 环境要求

- Node.js >= 22.5（需支持 `node:sqlite`；Node 22 需加 `--experimental-sqlite` 标志，Node 24+ 默认可用）
- npm >= 10

## 本地运行

### 方式一：开发模式（前后端热更新）

```bash
npm install
npm run dev
```

- 后端：`http://127.0.0.1:3000`
- 前端：`http://127.0.0.1:5173`（Vite 将 `/api` 代理到后端 3000）
- 首次使用需登录。服务端没有注册接口，账号需通过脚本初始化（`createAccountWithPassword`）。项目未提供开箱即用的建号命令，可按需编写一次性脚本，例如用 `tsx` 运行：

```ts
// scripts/create-account.ts（示例，需自行创建）
import { createAccountWithPassword } from '../src/server/services/auth';
import { openDatabase } from '../src/server/db/connection';
import { createSystemClock } from '../src/shared/date';

const db = openDatabase('data/sales-workbench.sqlite');
await createAccountWithPassword({ db, clock: createSystemClock() }, {
  username: 'admin',
  password: 'your-strong-password',
});
db.close();
```

若数据库里已有 `admin` 账号（如本项目自带的数据），直接用该账号登录即可。演示环境也可设置 `AUTO_LOGIN=1` 免登录。

### 方式二：构建后运行（生产形态）

```bash
npm install
npm run build
npm start
```

- 访问：`http://127.0.0.1:3000`
- 构建产物：`dist/client`（前端静态文件）、`dist/server/index.js`（后端）
- 首次启动会自动执行数据库迁移，并创建 `data/sales-workbench.sqlite`

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 同时启动前后端开发服务 |
| `npm run build` | 构建前端与后端 |
| `npm start` | 运行构建后的服务 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run lint` | oxlint 代码检查 |
| `npm run format` | Prettier 格式化 |
| `npm run format:check` | 检查格式 |
| `npm test` | 运行全部测试 |
| `npm run check` | 依次执行 typecheck、lint、format:check、test |

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 后端监听地址。对外部署设为 `0.0.0.0` |
| `PORT` | `3000` | 后端监听端口 |
| `AUTO_LOGIN` | 关闭 | 设为 `1` 或 `true` 开启免登录：无有效会话时自动用第一个账号登录并种 cookie |
| `NODE_ENV` | — | 部署时设为 `production` |

示例（对外提供服务的生产启动）：

```bash
HOST=0.0.0.0 PORT=8142 AUTO_LOGIN=1 node --experimental-sqlite dist/server/index.js
```

> Node 22 运行需要 `--experimental-sqlite`；若依赖中 `@fastify/static` 触发 `ERR_REQUIRE_ESM`，再加 `--experimental-require-module`（Node < 22.12）。

## 数据存储

- 数据库：`data/sales-workbench.sqlite`（SQLite，WAL 模式，自动迁移）
- 上传文件：`data/uploads/`
- 这两个目录已加入 `.gitignore`，不会进入版本库

## 部署说明（systemd + Nginx）

线上采用 systemd 托管 Node 服务，Nginx 反向代理并终止 HTTPS。

### 1. 服务文件

`/etc/systemd/system/sales-workbench.service`：

```ini
[Unit]
Description=Sales Workbench
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/sales-workbench
ExecStart=/usr/local/bin/node --experimental-sqlite --experimental-require-module dist/server/index.js
Environment=HOST=0.0.0.0
Environment=PORT=8142
Environment=NODE_ENV=production
Environment=AUTO_LOGIN=1
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now sales-workbench
```

### 2. Nginx 反代

若已有 `*.example.com` 通配符证书与按 Host 分流的 `map`，只需在 map 中增加一行：

```nginx
demo.example.com  8142;
```

然后 `nginx -t && systemctl reload nginx`。

独立 server 配置示例：

```nginx
server {
    listen 443 ssl http2;
    server_name demo.example.com;
    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;
    client_max_body_size 12m;

    location / {
        proxy_pass http://127.0.0.1:8142;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

注意 `client_max_body_size` 需大于上传上限（10MB）。

### 3. 更新发布

```bash
# 本地构建后上传 dist/ 到服务器目录，再重启
systemctl restart sales-workbench
```

## 健康检查

`GET /api/health` 返回服务与数据库状态：

```json
{ "ok": true, "data": { "status": "ok", "service": "sales-workbench", "database": "ok", "serverTime": "..." } }
```

## 安全提示

- 演示环境通过 `AUTO_LOGIN=1` 免登录，适合内网或演示用途；正式环境请关闭并妥善管理账号密码。
- 服务器建议使用 SSH 密钥登录，禁用密码登录。
- 敏感信息（`.env`、数据库、上传目录）均已忽略，不要提交到仓库。

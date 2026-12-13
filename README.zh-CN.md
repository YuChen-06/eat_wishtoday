# Eat WishToday 今天吃什么

面向河南农业大学的匿名校园选餐 PWA，配套 Fastify API、PostgreSQL 和可自行部署的 Admin。学生无需账号即可决定这一餐吃什么。

[**在线体验 →**](https://eat.ychub.xyz/)

[![Release](https://img.shields.io/github/v/release/YuChen-06/eat_wishtoday?include_prereleases&label=release)](https://github.com/YuChen-06/eat_wishtoday/releases)
[![License](https://img.shields.io/github/license/YuChen-06/eat_wishtoday)](LICENSE)
[![Check](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml/badge.svg)](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A524-339933)

<table>
<tr>
<td><img src="docs/screenshots/decide.png" width="210" alt="决定页面"></td>
<td><img src="docs/screenshots/result.png" width="210" alt="抽取结果"></td>
<td><img src="docs/screenshots/explore.png" width="210" alt="菜单浏览"></td>
</tr>
<tr><td align="center">决定</td><td align="center">抽取结果</td><td align="center">发现</td></tr>
<tr>
<td><img src="docs/screenshots/history.png" width="210" alt="本机用餐历史"></td>
<td><img src="docs/screenshots/settings.png" width="210" alt="外观设置"></td>
<td></td>
</tr>
<tr><td align="center">历史</td><td align="center">设置</td><td></td></tr>
</table>

截图来自 2026-12-13 的正式站点。

## 功能

- **决定**：按校区和食堂加权随机选餐，无限重抽，今日排除菜品/窗口，近期用餐仅降低权重。
- **发现**：搜索校园菜单，连续浏览价格和窗口位置，打开菜品详情。
- **本机历史**：记录已确认的一餐、补记过去用餐、修改或删除；数据保存在本机 IndexedDB。
- **真实供餐状态**：未配置供餐时段的启用菜品可以抽选；明确停售、停用、今日排除仍会排除。排班不是必填。
- **设置**：系统/浅色/深色、六种强调色、三档字号、本机历史和偏好重置。
- **PWA**：可安装、离线目录、Service Worker 即时更新，本地数据跨版本保留。
- **可下滑结果弹层**：真实手势关闭、统一操作区，不含装饰性假控件。
- **本机数据管理**：用餐记录校验后导出/导入，缓存清理只处理可重建资源，主题和偏好独立保留。
- **Admin**：目录、价格、媒体、CSV 导入导出、公告、数据质量、审计和范围 RBAC，支持 Cloudflare Access 或独立密码登录。

学生端不提供账号、收藏、评分、评论、分享和云同步。

## 快速开始

需要 Node.js 24+、npm 10+ 和 Docker Compose。

```bash
git clone https://github.com/YuChen-06/eat_wishtoday.git
cd eat_wishtoday
npm ci
cp .env.example .env
```

在 `.env` 设置 `POSTGRES_PASSWORD`，并让 `DATABASE_URL`、`TEST_DATABASE_URL` 使用同一密码。启动数据库并写入合成开发数据：

```bash
docker compose --env-file .env up -d --wait
npm run db:migrate
npm run db:seed
npm run dev
```

打开 <http://127.0.0.1:5173>。仓库内 fixture 为合成数据，不代表正式校园菜单。

生产构建预览（含 Service Worker）：

```bash
npm run preview   # http://localhost:58366
```

## Admin

先构建，再创建密码管理员（本地或选择密码登录的部署）：

```bash
printf '%s\n' "$ADMIN_PASSWORD" | node apps/api/dist/auth/admin-credential-command.js create operator
```

Cloudflare Access 可直接创建或映射管理员，无需密码凭据：

```bash
npm run admin:access -- grant operator@example.com Operator --create
npm run admin:access -- list
npm run admin:access -- revoke operator@example.com --grants
```

在 `.env.deploy` 配置 Access 环境，详见[认证](docs/authentication.md)和[部署](docs/deployment-cloudflare.md)。

## 架构

```mermaid
flowchart LR
  PWA["React PWA / IndexedDB"] --> CF["Cloudflare edge"]
  Admin["Admin 浏览器"] --> Access["Cloudflare Access"]
  Access --> CF
  CF --> N["nginx"]
  N --> API["Fastify API"]
  API --> DB[("PostgreSQL")]
  API --> M["MediaStorage"]
```

- `apps/web`：React 19、Vite、React Router、Radix、Lucide、`idb` IndexedDB、Workbox。
- `apps/api`：Fastify 5、TypeBox、OpenAPI、RFC 9457 错误、CSV 导入、媒体处理、审计。
- `packages/contracts`：共享请求/响应 schema。
- `packages/decision-engine`：候选过滤、加权抽取和供餐时段判断，Web 与 API 共用。
- `packages/db`：Drizzle schema 与 PostgreSQL 迁移。
- School → Campus → Canteen → Floor → Stall；Dish 通过 Offering 在 Stall 售卖，价格保留历史区间。

学生端请求匿名。Admin 按学校和目录 grant 授权；启用 Cloudflare Access 时，服务端使用官方 JWKS 验证 JWT。

## 自托管

仓库包含 Docker Compose、nginx、PostgreSQL、Cloudflare Tunnel profile 和部署示例：

- [Docker 部署](docs/deployment-docker.md)
- [Cloudflare Tunnel 与 Access](docs/deployment-cloudflare.md)
- [认证与管理员初始化](docs/authentication.md)
- [API 契约](docs/openapi.json)（由 Fastify schema 生成）
- [架构](docs/architecture.md)与[决策记录](docs/decisions.md)

## 开发

```bash
npm run check          # 类型检查、OpenAPI 漂移、单元测试
npm test               # 单元 + PostgreSQL 集成测试
npm run build
npm run test:e2e       # 隔离 PostgreSQL + Playwright
```

GitHub Actions 运行 check、生产构建、PostgreSQL 集成和核心 Chromium E2E。贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [GitHub 工作流](docs/github-workflow.md)。

## 许可证与归属

MIT。项目基于 [Bistu-OSSDT-2026/eat-what-today](https://github.com/Bistu-OSSDT-2026/eat-what-today) 的原始工作；其版权声明保留在 [LICENSE](LICENSE)。菜单照片与审核资料保留在 [docs/data](docs/data)。

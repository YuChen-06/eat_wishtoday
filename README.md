<p align="center"><img src="docs/assets/logo.svg" width="88" height="88" alt="今天吃什么"></p>

# 今天吃什么 Eat WishToday

简体中文 | [English](README.en.md)

今天吃什么（Eat WishToday）是一个面向校园食堂的轻量选餐工具。无需注册或登录，即可随机选餐、浏览菜单、查看窗口位置，并在本机保存用餐记录。

[**在线使用 →**](https://eat.ychub.xyz/)

[![Check](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml/badge.svg)](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml)
[![Release](https://img.shields.io/github/v/release/YuChen-06/eat_wishtoday?include_prereleases&label=release)](https://github.com/YuChen-06/eat_wishtoday/releases)
[![License](https://img.shields.io/github/license/YuChen-06/eat_wishtoday)](LICENSE)

<table>
<tr>
<td><img src="docs/screenshots/decide.png" width="210" alt="决定页面"></td>
<td><img src="docs/screenshots/result.png" width="210" alt="抽取结果"></td>
<td><img src="docs/screenshots/explore.png" width="210" alt="菜单浏览"></td>
</tr>
<tr><td align="center">决定</td><td align="center">抽取结果</td><td align="center">菜单浏览</td></tr>
<tr>
<td><img src="docs/screenshots/history.png" width="210" alt="本机用餐记录"></td>
<td><img src="docs/screenshots/settings.png" width="210" alt="设置页面"></td>
<td></td>
</tr>
<tr><td align="center">历史</td><td align="center">设置</td><td></td></tr>
</table>

截图来自 2026 年 12 月 13 日的线上版本。

## 功能

- **随机选餐**：在选定的校区和食堂范围内加权抽取，可无限重抽，支持今日排除菜品或窗口。近期吃过的菜只降低权重，不会减少可用候选；未配置供餐时段的菜品仍可被选中，已知停售、停用和今日排除会被过滤。启用只表示目录可用，可抽选还要求未被排除且没有已知停售；只有确认在售的菜品才标记为在售。
- **浏览菜单**：搜索校园菜单，按窗口查看价格和位置，打开菜品详情。价格和供餐时间可能调整，请以现场为准。
- **本机用餐记录**：记录已确认的一餐，也可以补记过去的用餐，并随时修改或删除。记录保存在本机 IndexedDB，可导出为 JSON 备份再导入。
- **设置**：系统、浅色或深色外观，六种强调色，三档字号，以及本机记录、用餐偏好和可重建缓存的清理。
- **可安装 PWA**：可以添加到主屏幕，离线时查看已缓存的菜单，版本更新后保留本机数据。
- **管理后台**：维护校区、食堂、楼层、窗口、菜品、价格和媒体，支持 CSV 导入导出、公告、数据质量检查和审计；通过 Cloudflare Access 或独立密码登录，并按学校范围授权。生产 Admin 运营暂缓开放，认证与授权代码保留。

学生端不提供账号、收藏、评分、评论、分享和云同步。

## 快速开始

需要 Node.js 24+、npm 10+ 和 Docker Compose。

```bash
git clone https://github.com/YuChen-06/eat_wishtoday.git
cd eat_wishtoday
npm ci
cp .env.example .env
```

在 `.env` 中设置 `POSTGRES_PASSWORD`，并让 `DATABASE_URL`、`TEST_DATABASE_URL` 使用同一密码。启动数据库并写入合成开发数据：

```bash
docker compose --env-file .env up -d --wait
npm run db:migrate
npm run db:seed
npm run dev
```

打开 <http://127.0.0.1:5173>。仓库内的 fixture 是合成数据，不代表线上校园菜单。

需要带 Service Worker 的生产构建时：

```bash
npm run preview   # http://localhost:58366
```

首次使用管理后台时，先构建，再创建密码管理员。生产站点当前暂未开放 Admin 运营；以下流程保留给自托管环境：

```bash
printf '%s\n' "$ADMIN_PASSWORD" | node apps/api/dist/auth/admin-credential-command.js create operator
```

使用 Cloudflare Access 时无需密码，可直接创建或映射管理员：

```bash
npm run admin:access -- grant operator@example.com Operator --create
npm run admin:access -- list
npm run admin:access -- revoke operator@example.com --grants
```

在 `.env.deploy` 中配置 Access 环境，详见[认证](docs/authentication.md)和 [Cloudflare 部署](docs/deployment-cloudflare.md)。

## 技术栈与架构

```mermaid
flowchart LR
  PWA["React PWA · IndexedDB"] --> CF["Cloudflare"]
  Admin["管理后台"] --> Access["Cloudflare Access"]
  Access --> CF
  CF --> N["nginx"]
  N --> API["Fastify API"]
  API --> DB[("PostgreSQL")]
  API --> Media["MediaStorage"]
```

- **前端**：React 19、Vite、React Router、Radix 控件、Base UI Drawer、Lucide 图标，`idb` 管理本机 IndexedDB，Workbox 生成 Service Worker。
- **后端**：Fastify 5、TypeBox 路由 schema、OpenAPI、RFC 9457 错误响应、CSV 导入、媒体处理和审计。
- **数据**：PostgreSQL，Drizzle schema 与迁移；媒体元数据在数据库中，图片文件通过 `MediaStorage` 接口存放。
- **共享包**：`packages/contracts` 提供请求/响应 schema，`packages/decision-engine` 提供候选过滤、加权抽取和供餐时段判断，由 Web 与 API 共用。

目录结构：`apps/web` 是学生端与后台界面，`apps/api` 是 Fastify 服务，`packages/*` 是共享包。

数据模型为 School → Campus → Canteen → Floor → Stall。Dish 通过 Offering 在窗口售卖，价格保留历史区间，供餐时间和日期例外可选。学生端请求匿名；后台请求按学校和目录范围授权，Cloudflare Access JWT 在服务端用官方 JWKS 校验。

## 自托管与文档

仓库包含 Docker Compose、nginx、PostgreSQL、Cloudflare Tunnel 配置和部署示例：

- [Docker 部署](docs/deployment-docker.md)
- [Cloudflare Tunnel 与 Access](docs/deployment-cloudflare.md)
- [认证与管理员初始化](docs/authentication.md)
- [API 契约](docs/openapi.json)（由 Fastify schema 生成）
- [架构](docs/architecture.md)与[决策记录](docs/decisions.md)
- [文档索引](docs/README.md)

## 开发与贡献

```bash
npm run check          # 类型检查、OpenAPI 漂移、单元测试
npm test               # 单元 + PostgreSQL 集成测试
npm run build
npm run test:e2e       # 独立 PostgreSQL + Playwright
```

GitHub Actions 会运行 `check`、生产构建、PostgreSQL 集成测试和核心 Chromium E2E。贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [GitHub 工作流](docs/github-workflow.md)。

## 许可证与归属

MIT。项目基于 [Bistu-OSSDT-2026/eat-what-today](https://github.com/Bistu-OSSDT-2026/eat-what-today) 的原始工作，其版权声明保留在 [LICENSE](LICENSE)。菜单照片与审核资料保留在 [docs/data](docs/data)。

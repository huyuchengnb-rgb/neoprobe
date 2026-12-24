# RXSend 资源平台整合开发规格书（方案 A）

> 文档状态：已按方案 A 更新  
> 更新日期：2026-12-24  
> 所属项目：huyuchengnb-rgb/neoprobe  
> 目标：在现有 RXSend 整合器网站中增加个人 R2 作品库，同时完整保留原 OpenList 资源站。

## 1. 最终决策与范围

采用 **A：个人 R2 作品库 + 原 OpenList 目录并存**。

- 玩家仍从现有网站 https://s0yor1n.cv/#rx 进入 RX 美化资源站。
- 新增「我的作品」栏目，展示用户自己制作并主动发布的美化包。
- 原有资源调整为「原资源目录」，继续读取 https://rx.l1ght.xyz/。
- 两套资源各自拥有独立的数据源、搜索状态、目录/详情状态和错误提示。
- 原 OpenList 不迁移、不复制、不删除、不改造其存储，也不因新 API 故障而失效。
- 作品发布权限只属于站点管理员；玩家只能浏览和下载，不开放用户投稿、注册、评论或社区上传。

本项目是 **Neoprobe 现有仓库内的增量功能**，不再建立独立的 rxsend-mods GitHub 仓库，也不再开发第二套面向玩家的公共资源站前端。此前“独立 Astro 公共资源站”的方案由本规格书取代；Astro/TypeScript 仅用于受保护的管理端。

## 2. 当前项目基线（必须先理解）

### 2.1 在线网站

- 仓库：huyuchengnb-rgb/neoprobe
- 在线站点：https://s0yor1n.cv/
- GitHub Pages 源文件：docs/index.html
- 主要入口：顶部导航的 #rx，对应 #view-rx。
- 当前 #view-rx 已有原生 OpenList 目录浏览器，以及切换到原站 iframe 的功能。
- 现有 OpenList API 来源为 https://rx.l1ght.xyz，当前代码使用：
  - /api/public/settings
  - /api/fs/list
  - /api/fs/search
  - /api/fs/get
- 当前前端已有目录面包屑、当前目录过滤、全站搜索、分页加载、文件下载/复制直链、目录说明和原站 iframe 视图。必须逐项保留。

### 2.2 Pages 构建方式

- tools/build_pages.py 从 docs/ 复制在线站点文件到 Pages 构建目录，并写入服务器快照。
- 在线网站的本次 UI 改造应以 docs/index.html 为入口。
- neoprobe/web/index.html 是桌面软件/本地 Web 面板资源，不属于本次“在线网站整合”范围。除非用户之后明确要求同步桌面端，否则不要修改它。
- 不要把新管理端构建产物放入 docs/，避免被现有 Pages 工作流公开发布。

### 2.3 现有 Cloudflare 与部署链路

以下均为现有生产功能，列为不可触碰的保护对象：

- Worker：rxsend-players
- 域名：players.s0yor1n.cv
- 源码：tools/population/worker.mjs
- 配置：tools/population/wrangler.toml
- KV binding：CRON_STATE（现有 namespace ID 必须原样保留）
- Cron：每 5 分钟运行
- Secret：PAGES_DISPATCH_TOKEN
- GitHub Pages 工作流：.github/workflows/pages.yml
- 现有 GitHub Pages 自定义域名、DNS、KV、Cron、缓存键、人数查询接口和快照触发逻辑

新资源平台必须使用独立 Worker、独立 D1、独立 R2 bucket、独立 secrets 和独立部署配置。禁止复用 rxsend-players 的 Worker、KV、Secret 或路由。

## 3. 用户体验与页面结构

### 3.1 入口和栏目

在现有 #view-rx 内增加资源来源切换：

1. **原资源目录**：现有 OpenList 功能。
2. **我的作品**：新增 R2 作品库。

为了避免现有玩家的操作习惯突然改变，首次进入 #rx 时默认显示「原资源目录」。用户主动切换后才显示「我的作品」。两栏可使用现有 Endfield 视觉系统、颜色变量、按钮、面板和动效，不另造一套视觉语言。

### 3.2 原资源目录

- 原有 OpenList API 请求、参数、目录路径处理、搜索、分页、下载链接解析、公告和 iframe 逻辑保持原样。
- 原有 DOM ID、事件处理和 rxState 不得被新模块复用或覆盖。
- 可以将现有区域包裹在新的栏目容器中，但不得重写其内部逻辑。
- 原站接口失败时，仍显示原有错误提示，并保留“切换原站视图”和“新窗口打开”兜底。
- 新 R2 API 故障不能影响 OpenList 浏览。

### 3.3 我的作品

公共展示至少包括：

- 作品列表、封面、标题、简介、分类、标签。
- 作品详情、适用游戏/版本说明、安装说明、注意事项。
- 当前推荐版本、历史版本、更新日期和更新日志。
- 文件大小、下载按钮和下载次数。
- 作品搜索、分类筛选、排序和分页。
- 图片预览；无封面时显示统一占位图。
- 空列表、加载中、无搜索结果、接口不可用和下载失败等状态。

仅展示状态为 published 的作品与版本。草稿、未发布版本、已归档作品及管理信息不得从公共 API 泄漏。

### 3.4 搜索和状态隔离

- 原 OpenList 使用现有 rx-search 和 rxState。
- 新作品库使用独立命名空间，例如 mods-search、modsState、modsLoadList() 等。
- 两栏搜索词、分页、排序、加载状态、错误状态不能串用。
- 保留键盘 / 搜索快捷键：根据当前活动栏目聚焦对应搜索框。
- 页面切换、深浅主题、窄屏布局、无障碍焦点和现有 #rx hash 行为不得回归。

## 4. 技术架构

### 4.1 总体结构

| 层 | 组件 | 职责 |
|---|---|---|
| 玩家入口 | 现有 GitHub Pages：s0yor1n.cv/#rx | 两栏资源入口、作品列表和详情 |
| 原资源 | OpenList：rx.l1ght.xyz | 继续提供现有目录、搜索和下载 |
| 新 API | 独立 Cloudflare Worker：建议命名 rxsend-mods | 公共查询、下载、管理 API、上传会话 |
| 元数据 | 独立 Cloudflare D1 | 作品、版本、分类、上传会话、审计记录 |
| 文件存储 | 独立且默认私有的 Cloudflare R2 bucket | 美化包压缩档、封面和预览图 |
| 管理端 | Astro + TypeScript，部署为 Cloudflare Worker Static Assets | 作品编辑、版本管理、拖拽上传和发布 |
| 管理权限 | Cloudflare Access | 保护管理端和全部管理 API |

优先在同一个 Neoprobe 仓库中建立 tools/mods-platform/，集中保存新 Worker、管理端、数据库迁移、测试和部署说明。不得将其混入 tools/population/。

优先采用一个独立 Worker 应用承载管理端静态资源与 API；若 Cloudflare Access 的域名/路径保护或 Worker Static Assets 的实际配置不适合合并，可拆成管理端和 API 两个 Worker，但仍在同一仓库、共用本项目专属 D1/R2，且不得影响旧 Worker。

### 4.2 域名规划

| 地址 | 用途 | 状态 |
|---|---|---|
| https://s0yor1n.cv/#rx | 唯一规范的玩家入口 | 现有 |
| https://rxsend.annorin.com | 之前规划的独立资源站域名 | 改为可选跳转别名，指向 s0yor1n.cv/#rx；不再部署第二套公共站 |
| https://api.rxsend.annorin.com | 新资源 API | 建议，部署前检查 DNS |
| https://admin.rxsend.annorin.com | 受 Access 保护的管理端 | 建议，部署前检查 DNS |

域名只是规划，不代表已创建 DNS 记录或 Cloudflare 应用。Codex 不得擅自修改 DNS、接管现有主机名或创建生产资源。cdn.rxsend.annorin.com 暂不需要：MVP 使用私有 R2 bucket，由 Worker 对已发布对象进行授权读取和流式下载，避免整个 bucket 被公开暴露。

### 4.3 技术选型

- 管理端：Astro + TypeScript。
- Cloudflare 部署：Workers + Workers Static Assets。
- 数据库：Cloudflare D1，使用 SQL migration。
- 文件：Cloudflare R2 binding。
- 管理身份：Cloudflare Access。
- 本仓库已有 Wrangler 配置，遵循现有项目使用 Wrangler 的约定；不要为了新模块改用另一套 CLI，也不要把现有 Pages 项目迁移到 Workers。
- 不得把 R2 S3 密钥、Access 密钥、GitHub token 或任何生产 secret 写进源码、配置样例、提交记录或浏览器代码。

## 5. 数据模型

以下为 MVP 概念模型，Codex 实施前需按当前 D1/SQLite 支持情况设计迁移 SQL。

### 5.1 mods：作品

建议字段：

- id：不可变主键。
- slug：公开 URL 使用的唯一标识。
- title、summary、description。
- category、tags_json。
- game_name、game_version、compatibility_notes。
- cover_key：R2 object key。
- status：draft、published、archived。
- active_version_id：当前推荐版本。
- created_at、updated_at、published_at。

### 5.2 mod_versions：版本

建议字段：

- id、mod_id、version。
- object_key：该版本独立且不可覆盖的 R2 key。
- original_filename、content_type、size_bytes、etag。
- changelog、install_notes。
- status、created_at、published_at。
- download_count。

每次替换文件都创建新版本和新 object key，不得覆盖旧版本对象。允许把历史版本重新设为 active version，以实现回滚。

### 5.3 upload_sessions：上传会话

记录：

- 会话 ID、关联作品/版本、目标 object key。
- 原始文件名、文件大小、MIME、总分片数、分片大小。
- R2 multipart upload ID（大文件）。
- 已完成分片及 ETag，或可重建的分片状态。
- 创建者、状态、过期时间和完成时间。

会话必须绑定通过 Access 验证的管理员身份。不得仅凭客户端传来的 upload ID 授权。

### 5.4 admin_audit_logs：管理审计

记录创建、编辑、发布、撤回、归档、版本切换和删除等管理动作。不要记录密码、Access token、签名 URL 或文件内容。

### 5.5 数据规则

- D1 保存元数据；R2 保存二进制文件。
- 公共 API 只读取 published 作品和已发布版本。
- 归档优先软删除；硬删除必须是明确的二次确认操作，并先确认数据库引用与 R2 对象关系。
- 不记录访问者 IP，不做用户画像。
- SQL 使用参数绑定；列表分页排序必须稳定且有上限。

## 6. API 设计

统一使用 /v1 版本前缀，统一 JSON 错误结构，限制请求体和分页上限。

### 6.1 公共 API（无需登录）

- GET /v1/public/mods：公开作品列表，支持关键词、分类、排序和分页。
- GET /v1/public/mods/:slug：作品详情和已发布版本。
- GET /v1/public/mods/:slug/versions/:version/download：检查发布状态、更新下载计数，并流式返回对应 R2 文件。
- GET /v1/health：健康检查，不暴露账号、绑定 ID 或内部配置。

公共 API 不提供目录遍历、bucket listing、草稿查询或上传能力。

### 6.2 管理 API（必须经过 Access）

- GET /v1/admin/mods：管理列表，包含草稿和归档状态。
- POST /v1/admin/mods：创建作品草稿。
- PATCH /v1/admin/mods/:id：修改作品元数据。
- POST /v1/admin/mods/:id/versions：创建版本记录。
- POST /v1/admin/uploads：创建上传会话。
- GET /v1/admin/uploads/:id：查询会话状态并恢复上传。
- PUT /v1/admin/uploads/:id/parts/:partNumber：上传一个分片。
- POST /v1/admin/uploads/:id/complete：完成 multipart 并核验对象。
- POST /v1/admin/uploads/:id/abort：取消上传并清理未完成的 multipart。
- POST /v1/admin/mods/:id/publish：发布作品或版本。
- POST /v1/admin/mods/:id/unpublish：撤回发布。
- POST /v1/admin/mods/:id/archive：归档作品。

所有管理路由必须在服务端验证 Access JWT 的签名、issuer、audience、有效期和管理员邮箱白名单。仅隐藏前端按钮或信任请求头中的邮箱都不构成授权。

## 7. 上传系统

### 7.1 交互要求

管理端必须支持：

- 拖拽上传和文件选择。
- 上传队列、单文件进度和总进度。
- 上传速度、已完成大小和失败状态。
- 失败后只重试失败的分片，不要求重新上传成功分片。
- 取消上传。
- 刷新页面后重新选择同一文件并恢复未完成会话（需校验文件名、大小和必要的文件指纹）。
- 上传完成后显示服务端确认的文件大小和版本信息。
- 发布前可预览作品详情；上传成功不等于自动公开发布。

### 7.2 R2 上传实现

- 小文件可通过 Worker 的 R2 binding 执行单次 put。
- 大文件采用 R2 Workers multipart API：create、uploadPart、complete、abort。
- multipart 的 upload ID 和分片 ETag 必须保存在可恢复的会话状态中；可由 D1 保存，不能只依赖某个 Worker isolate 的内存。
- 浏览器使用可报告上传进度的上传方式（例如 XMLHttpRequest 的 upload progress）逐片上传；分片失败可独立重试。
- 分片大小、并发数和最大文件大小必须结合当前 Cloudflare Worker 请求体限制、R2 multipart 规则和实际网络测试确定，不得凭旧资料硬编码。
- **不得把 R2 presigned URL 当成 multipart 的完整实现。** Cloudflare 当前文档列出的 presigned URL 方法是 GET、HEAD、PUT、DELETE；HTML form POST multipart 不支持。需要 multipart 时应通过 Worker 的 R2 multipart API 实现。
- Worker 完成上传后必须用 R2 head 等方式核验对象存在、大小和元数据，再允许版本进入待发布状态。
- 未完成会话必须可 abort；设置会话 TTL，并提供定期或惰性清理策略。

参考：
- [R2 Workers multipart uploads](https://developers.cloudflare.com/r2/api/workers/workers-multipart-usage/)
- [R2 presigned URLs and supported methods](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
- [R2 upload methods and limits](https://developers.cloudflare.com/r2/objects/upload-objects/)

### 7.3 文件校验

- 服务器端重新校验扩展名、MIME、文件大小和目标作品/版本权限；不能信任浏览器传值。
- 文件名只作为显示元数据，R2 key 使用服务端生成的随机/不可预测 ID，禁止路径穿越。
- 初始允许的作品包格式可配置为 .zip、.7z、.rar、.gma、.vpk；图片可配置为 .jpg、.jpeg、.png、.webp、.avif。
- 初始拒绝直接上传 .exe、.dll、.bat、.cmd、.ps1、.sh 等可执行文件；压缩包不在服务器端解压或执行。
- 最大文件大小应由 API 返回的配置驱动，前后端双重校验。
- 不得在没有用户明确要求的情况下添加文件解压、代码执行、自动安装或客户端注入功能。

## 8. 文件访问与下载

- R2 bucket 默认保持私有，不启用 r2.dev 公共开发 URL。
- 公共下载必须先查询 D1，确认作品和版本处于已发布状态，再从 R2 读取对象并流式返回。
- 下载使用安全的 Content-Disposition，保留原始文件名但正确转义。
- 对不可变的已发布版本可设置合理的公开缓存头；草稿、管理 API、上传状态一律 private, no-store。
- 支持大文件流式响应；评估并实现 HTTP Range/断点续传，避免把整个文件读入 Worker 内存。
- 下载计数采用 D1 原子更新；不保存访问者 IP。
- R2 object key 不直接暴露为可枚举目录；不提供 bucket listing API。

参考：[R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)。本项目 MVP 选择私有 bucket + Worker 受控下载，而不是直接公开整个 bucket。

## 9. 安全要求

1. 管理端由 Cloudflare Access 保护，限制到管理员指定邮箱。
2. 所有管理 API 独立验证 Access JWT；必须覆盖管理 UI 和每一条管理 API 路由。
3. Access token、R2 密钥和其他 secret 仅通过 Cloudflare secrets 管理，不进 Git。
4. 公共 API 只读已发布数据；管理 API 不可匿名调用。
5. CORS 使用精确来源白名单，至少允许 https://s0yor1n.cv；禁止 *。
6. 校验 Origin、HTTP method、Content-Type、请求大小和速率；对状态变更操作考虑 CSRF 防护。
7. 对文件名、标题、说明、标签和 Markdown/链接输出做安全转义；不允许原始 HTML 注入。
8. 管理端和 API 不回显内部异常、数据库结构、secret、Access claims 全量内容。
9. 上传和删除动作写入审计日志；错误日志不得包含凭证或签名 URL。
10. 不使用现有 PAGES_DISPATCH_TOKEN 作为新系统凭证。

## 10. 现有功能保护清单

以下项目不得因本功能而重构、删除、迁移或改变配置：

- docs/index.html 中服务器监控、人数、地图、回合倒计时、战局事件、延迟估算、挤服、GOC、RX Wiki、MIO 服规等现有功能。
- 原 OpenList 资源站的全部 API、DOM ID、状态变量、搜索和 iframe 兜底。
- neoprobe/web/index.html 与桌面版资源（本期不改）。
- tools/population/worker.mjs。
- tools/population/wrangler.toml。
- CRON_STATE KV、现有 Cron、Worker 域名和缓存键。
- PAGES_DISPATCH_TOKEN 与 players.s0yor1n.cv。
- .github/workflows/pages.yml 和 tools/build_pages.py 的现有快照部署逻辑。
- 现有 Pages 自定义域名和 DNS。

新代码、新迁移、新 secret、新 bucket、新数据库、新 Worker 和新部署工作流必须独立命名。

## 11. 里程碑

| 阶段 | 内容 | 完成标准 |
|---|---|---|
| M0 基线审计 | 检查 Git 状态、页面结构、OpenList 逻辑、现有 Worker/Pages 配置和测试 | 形成基线记录；明确不改文件清单 |
| M1 平台骨架 | 新增 tools/mods-platform/、TypeScript/Astro、Worker 配置、D1 migration 和本地开发说明 | 本地管理端可启动；Worker 可本地运行；旧项目不受影响 |
| M2 API 与数据层 | 公共查询、管理 CRUD、版本模型、Access 校验、R2 上传会话和下载流 | 单元测试覆盖授权、发布过滤、版本和上传状态 |
| M3 管理端 | 作品编辑、版本、封面、拖拽上传、进度、重试、恢复、发布/撤回 | 本地端到端上传、失败重试、恢复和发布通过 |
| M4 网站整合 | 在 docs/index.html 的 #view-rx 中增加两栏切换和个人作品 UI | OpenList 原样可用；个人作品 API 正常；两个模块故障互不影响 |
| M5 验收与部署准备 | 回归测试、移动端/深浅主题、Access、备份、部署手册 | 验收清单全通过；未获授权不操作生产资源 |
| M6 生产发布 | 用户确认后创建/绑定生产资源、配置 DNS/Access/secrets、部署 Worker | 线上健康检查、公开浏览、管理登录、上传/下载和旧功能回归通过 |

## 12. 验收标准

### 12.1 原功能回归

- s0yor1n.cv 正常加载，所有原有顶部导航可用。
- #rx 默认仍显示原资源目录。
- OpenList 目录进入、面包屑、当前目录过滤、全站搜索、分页、下载、复制链接、公告、iframe 和新窗口兜底全部正常。
- 原 OpenList API 断开时，个人作品栏目仍能使用；新 API 断开时，原 OpenList 仍能使用。
- 服务器监控、挤服、GOC、Wiki、MIO 服规无回归。
- 桌面版 neoprobe/web/index.html 不发生无关变化。

### 12.2 新功能验收

- 未登录玩家可浏览已发布作品、搜索、查看版本和下载。
- 草稿、未发布版本、归档内容不会通过公共 API 获取。
- 未通过 Access 的用户不能访问管理页面或任何管理 API。
- 管理员可创建作品、拖拽上传、看到真实进度、重试失败分片、恢复会话、创建版本、发布、撤回和归档。
- 下载大文件不要求 Worker 将整个对象读入内存；支持范围请求或记录明确的断点续传限制。
- 版本文件不会被后续上传覆盖。
- 上传完成但未发布的文件不会公开。
- 下载计数正确，且不记录 IP。

### 12.3 部署验收

- 新系统的 Worker、D1、R2、Access、域名和 secrets 与 rxsend-players 完全独立。
- Pages 工作流和现有 Cron 继续工作。
- 新功能回滚不需要回滚或改动旧 Worker。
- 所有生产配置变更均有清单和用户确认记录。

## 13. 明确不做的事情

- 不替换 OpenList，不迁移原资源。
- 不把原资源站改成第二套独立公共网站。
- 不改造现有服务器监控或桌面端。
- 不向公众开放上传、注册、评论、评分或用户投稿。
- 不启用公开 R2 bucket 或 r2.dev 作为生产下载入口。
- 不擅自创建生产 DNS、Access 应用、D1、R2 或 Worker。
- 不在未经确认时部署生产版本。

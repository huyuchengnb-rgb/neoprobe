# Codex 执行任务书：Neoprobe 内集成 RXSend 个人 R2 作品库

> 任务版本：方案 A（个人 R2 作品库 + 原 OpenList 并存）  
> 更新日期：2026-12-24  
> 仓库：huyuchengnb-rgb/neoprobe  
> 本地目录：D:\workbuddy\neoprobe  
> 权威规格：planning/rxsend-resource-platform-spec.md

## 0. 总任务

在已经上线的 Neoprobe / RXSend 整合器网站中增加「我的作品」栏目。作品元数据存入 Cloudflare D1，美化包和图片存入 Cloudflare R2，提供 Cloudflare Access 保护的网页管理端。

**必须增量开发，不得重写现有网站，不得替换 OpenList，不得建立第二套面向玩家的公共资源站。**

玩家仍从 https://s0yor1n.cv/#rx 进入。现有 RX 栏目内增加两个独立子栏目：

- 「原资源目录」：保留现有 OpenList，首次进入默认选中。
- 「我的作品」：新增个人 R2 作品库。

只分享用户自己制作的美化包。玩家只能浏览和下载，不开放用户投稿、注册、评论或社区上传。

先完整阅读 planning/rxsend-resource-platform-spec.md。若仓库现状与规格不一致，先报告差异，不得擅自扩大范围。

## 1. 最高优先级保护规则

### 1.1 不得修改的生产链路

除非用户另行明确授权，禁止修改：

- tools/population/worker.mjs
- tools/population/wrangler.toml
- Worker rxsend-players
- players.s0yor1n.cv
- CRON_STATE KV namespace 及其现有 ID
- 现有每 5 分钟 Cron
- PAGES_DISPATCH_TOKEN
- .github/workflows/pages.yml
- tools/build_pages.py 的既有快照和 Pages 构建逻辑
- 现有 Pages 自定义域名和 DNS

新平台必须使用独立 Worker、D1、R2 bucket、secrets 和部署配置。不得复用旧 Worker、KV、Secret 或路由。

### 1.2 网站保护

本期在线网站源文件是 docs/index.html。不要修改 neoprobe/web/index.html、桌面软件 WebView 资源或打包产物；本次只整合在线网站。

不要把管理端静态文件放进 docs/，否则会被现有 GitHub Pages 公开发布。

服务器监控、人数、地图、回合、延迟估算、挤服、GOC、RX Wiki、MIO 服规等均不在本任务重构范围内。

### 1.3 OpenList 保护

现有 #view-rx 中的 OpenList 原生目录浏览和原站 iframe 必须保留。不要重写或替换：

- RX_ORIGIN、rxState、rxPost()
- rxLoadSettings()、rxLoadDir()、rxGlobalSearch()
- rxResolveFileUrl()、rxRender() 及其既有行为
- 现有 rx-* DOM ID
- 原有目录面包屑、分页、过滤、搜索、下载、复制链接、公告和 iframe 切换

允许在现有内容外层增加栏目切换容器，不得改变 OpenList 的 API 参数、路径处理、下载签名和错误兜底。

新模块使用独立命名空间，例如 modsState、mods-* DOM ID、modsLoadList()、modsLoadDetail()。绝不复用或污染 rxState。

## 2. M0：基线审计

开始编码前：

1. 进入 D:\workbuddy\neoprobe，检查 git status、当前分支、未提交改动和最近提交；不得覆盖或清理用户已有改动。
2. 从 main 创建独立功能分支，例如 feature/rxsend-personal-r2-library。若同名分支存在，先检查其状态。
3. 阅读 README.md、docs/index.html、tools/build_pages.py、.github/workflows/pages.yml、tools/population/worker.mjs、tools/population/wrangler.toml、neoprobe/web/index.html（只作对照，不编辑）和 tests/ 下现有测试。
4. 确认 tools/build_pages.py 从 docs/复制在线站点文件。
5. 记录原 OpenList 模块入口、关键函数、DOM ID、快捷键、iframe 和失败兜底。
6. 执行基线测试并记录结果：
   - python -m unittest discover -s tests -v
   - node --test tests/test_web_latency.cjs tests/test_round_events.cjs
7. 环境/网络问题与代码问题分开记录；不得为通过测试删除旧测试。

M0 完成后输出审计摘要：当前分支、工作区状态、基线测试结果、将新增和修改的文件、明确不会碰的文件。无冲突后继续。

## 3. M1：新平台骨架

在 Neoprobe 仓库内新增独立目录：

~~~text
tools/
  mods-platform/
    package.json
    astro.config.mjs
    tsconfig.json
    wrangler.toml
    src/
    migrations/
    tests/
    README.md
~~~

具体结构可按当前 Astro Cloudflare adapter 和 Workers Static Assets 推荐方式调整，但必须满足：

- 不放进 docs/，不混入 tools/population/。
- 新 Worker 独立命名，建议 rxsend-mods。
- 独立 D1 binding、R2 binding、配置和 secrets。
- 使用本仓库现有 Wrangler 工作方式；先检查版本和配置，不要擅自切换 CLI。
- 管理端使用 Astro + TypeScript；玩家公共展示仍由现有 docs/index.html 提供。
- 本地环境与生产环境分离；不要求真实生产 secret 才能运行 UI 和单元测试。
- 不把生产 token、Access 凭证或 R2 密钥写入源码、配置样例或浏览器代码。

域名规划（仅规划，不代表已创建）：

- 玩家入口：https://s0yor1n.cv/#rx
- rxsend.annorin.com：改为可选跳转别名，指向现有玩家入口，不再部署第二套公共站。
- API 建议：https://api.rxsend.annorin.com
- 管理端建议：https://admin.rxsend.annorin.com

不得擅自创建 DNS、接管现有主机名或修改生产域名。若域名不可用，先报告并等待确认。

## 4. M2：D1 与 Worker API

### 4.1 数据库

至少设计以下表：

- mods：作品主记录、slug、标题、简介、分类、标签、兼容性、封面 key、发布状态和当前版本。
- mod_versions：不可变版本、R2 key、原文件名、MIME、大小、ETag、更新日志、发布时间和下载计数。
- upload_sessions：上传会话、管理员身份、目标 object key、R2 multipart upload ID、分片参数、完成状态和 TTL。
- admin_audit_logs：创建、编辑、发布、撤回、归档、版本切换和删除审计。

可按实现需要增加 upload_parts 等表。SQL 必须符合 D1/SQLite 语法。Migration 不得清空或重建现有数据库。

每次上传新文件都创建新的版本对象和新的 R2 key，禁止覆盖旧版本文件。

### 4.2 公共 API

实现：

- GET /v1/public/mods
- GET /v1/public/mods/:slug
- GET /v1/public/mods/:slug/versions/:version/download
- GET /v1/health

公共接口只返回已发布作品和版本。草稿、未发布版本、归档内容、内部 object key、管理员邮箱和上传会话不得泄漏。

### 4.3 管理 API

实现：

- GET /v1/admin/mods
- POST /v1/admin/mods
- PATCH /v1/admin/mods/:id
- POST /v1/admin/mods/:id/versions
- POST /v1/admin/uploads
- GET /v1/admin/uploads/:id
- PUT /v1/admin/uploads/:id/parts/:partNumber
- POST /v1/admin/uploads/:id/complete
- POST /v1/admin/uploads/:id/abort
- POST /v1/admin/mods/:id/publish
- POST /v1/admin/mods/:id/unpublish
- POST /v1/admin/mods/:id/archive

统一错误格式；限制 body size、分页上限、字段长度和请求频率；SQL 使用参数绑定。

### 4.4 Access 验证

- Cloudflare Access 保护管理 UI 和所有管理 API。
- Worker 必须在服务端验证 Access JWT：签名、issuer、audience、有效期和管理员邮箱白名单。
- 不得只隐藏前端按钮，也不得只信任未经验证的 X-Auth-Email 等请求头。
- 如果 UI 与 API 使用不同 hostname/path，必须确认 Access 策略确实覆盖每条管理 API；如路径保护难以正确配置，使用独立受保护的管理 API hostname。
- 公共 GET API 不得被 Access 登录墙拦截。
- 本地测试可以使用测试身份/JWT，但不得加入生产绕过开关。

## 5. M3：R2 上传、版本与下载

### 5.1 Bucket

- 新建独立 R2 bucket，建议 rxsend-mods-private。
- 默认私有；不启用 r2.dev 公共开发 URL。
- 不开启 bucket listing 公共接口。
- 文件通过 Worker binding 访问。

### 5.2 上传交互

管理端必须支持：

- 拖拽上传和文件选择。
- 上传队列、单文件进度和总进度。
- 上传速度、已完成大小和失败状态。
- 失败后只重试失败分片，不重新上传已成功分片。
- 取消上传。
- 刷新页面后重新选择同一文件，查询并恢复有效会话。
- 上传完成后显示服务端确认的文件大小和版本信息。
- 上传完成后仍保持 draft，只有管理员点击发布才公开。

小文件可使用 Worker R2 binding 单次 put；大文件使用 R2 Workers multipart API。分片大小、并发数和最大文件大小依据当前 Cloudflare 文档、Worker body limit 和实际测试确定。

浏览器使用能报告上传进度的方式（例如 XMLHttpRequest upload progress）逐片上传。upload ID 和分片 ETag 必须可恢复，不能只存在 Worker 内存。

**不要把 presigned URL 当成 multipart 的完整方案。** R2 当前 presigned URL 支持 GET、HEAD、PUT、DELETE；multipart 应通过 Worker R2 multipart API 实现。实施前阅读：
- https://developers.cloudflare.com/r2/api/workers/workers-multipart-usage/
- https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/objects/upload-objects/

### 5.3 文件规则

默认可配置白名单：

- 作品包：.zip、.7z、.rar、.gma、.vpk
- 图片：.jpg、.jpeg、.png、.webp、.avif

初始拒绝直接上传 .exe、.dll、.bat、.cmd、.ps1、.sh 等可执行文件。压缩包不在服务器端解压或执行。

服务端重新校验扩展名、MIME、大小和关联记录权限。R2 key 由服务端生成，不使用用户文件名作为路径。文件名只作为数据库元数据和下载时的展示名称。

### 5.4 下载

- 公共下载路由先查询 D1，确认作品/版本 published，再通过 R2 binding 读取并流式返回。
- 不允许直接公开整个 bucket。
- 大文件不能整体读入 Worker 内存。
- 支持 Range/断点续传；如受技术限制不支持，记录限制和替代方案。
- 设置安全的 Content-Disposition。
- 版本 object key 不可变；发布、撤回或切换版本不覆盖历史对象。
- 下载计数用 D1 原子更新，不保存 IP。
- 已发布且不可变版本可使用公开缓存；草稿和管理接口必须 no-store。

## 6. M4：管理端 UI

管理端必须能完成：

1. 管理员登录（Cloudflare Access）。
2. 作品列表、搜索、分类和状态筛选。
3. 新建作品草稿。
4. 编辑标题、简介、分类、标签、兼容版本、安装说明和注意事项。
5. 上传/替换封面。
6. 上传新版本，显示拖拽区、队列、真实进度、失败重试和恢复。
7. 编辑版本号和更新日志。
8. 预览发布效果。
9. 发布、撤回、归档。
10. 查看历史版本和下载次数。
11. 查看操作结果和错误信息。

管理端使用简约资源管理界面，保持清晰、轻量、移动端可操作。不要做与资源管理无关的复杂仪表盘。

## 7. M5：整合在线网站

只修改 docs/index.html 中必要的 #view-rx 结构和脚本。

- 在现有 RX 美化资源站标题下增加「原资源目录」「我的作品」两个来源切换按钮。
- 默认选中「原资源目录」。
- 原 OpenList 内容完整包裹在原资源容器中，不改变内部 DOM ID 和函数。
- 新建独立个人作品容器、搜索框、列表、详情面板和加载状态。
- 新模块使用 mods-* ID，避免冲突。
- 使用现有 CSS 变量、面板、按钮和响应式断点；适配桌面、平板、窄屏手机和深浅主题。
- 键盘 / 快捷键聚焦当前活动栏目的搜索框。
- OpenList 继续使用原 RX_ORIGIN 和原 API；个人作品只请求新 API。
- 两套资源使用独立状态、渲染函数、搜索词和分页。
- 个人作品 API 不可用时，只在「我的作品」显示错误，原资源目录继续可用；OpenList 不可用时反之。
- 进入 #rx 不应同时触发不必要的全量请求；个人作品首次切换时再懒加载。
- 不改变其他 view 的 hash 路由和顶部 tab 状态。

## 8. M6：测试

### 8.1 原项目回归

执行：

- python -m unittest discover -s tests -v
- node --test tests/test_web_latency.cjs tests/test_round_events.cjs
- python tools/build_pages.py --out _site

如构建依赖外部服务器/网络而失败，记录具体原因，不要修改旧逻辑绕过测试。启动本地静态服务检查 _site，不要把构建输出写回 docs/。

### 8.2 新模块测试

至少覆盖：

- D1 migration 可在本地成功执行。
- 公共列表只返回 published 作品。
- 公共详情不会泄漏 draft 或 archived。
- 未授权请求无法访问任意 admin API。
- Access JWT 无效、过期、aud 不匹配或邮箱不在白名单时拒绝。
- 上传会话只允许创建者继续、完成或 abort。
- multipart 创建、分片上传、单片失败重试、完成和取消。
- 上传完成后 R2 object 大小核验。
- 上传成功但未发布时，公共下载不可访问。
- 发布后下载正常，下载计数正确。
- 不同版本 object key 不同，旧版本仍可下载。
- 大文件流式下载与 Range 行为。
- CORS 只允许明确来源。
- API 错误不泄漏 secret 或内部栈信息。

### 8.3 页面验收

手动检查：

- #rx 首次进入默认原资源目录。
- OpenList 目录浏览、面包屑、过滤、全站搜索、分页、下载和 iframe 兜底。
- 我的作品列表、搜索、详情、版本和下载。
- 两栏反复切换后状态不串线。
- 新 API 离线时 OpenList 正常；OpenList 离线时个人作品正常。
- / 快捷键、深浅主题、移动端布局。
- 其他导航与功能无回归。

## 9. 部署和权限边界

**代码实现和本地验收不等于生产部署授权。**

在用户明确确认之前，不得：

- 创建或删除生产 R2 bucket、D1 database 或 Worker。
- 修改生产 DNS、域名绑定、Access 应用或策略。
- 写入生产 secrets。
- 执行 wrangler deploy。
- 合并到 main。
- 修改 Pages 工作流。
- 删除或覆盖任何现有资源。

可在本地完成代码、migration、测试、README 和部署清单。需要生产配置时，先列出资源名称、域名、绑定、权限、费用/额度影响和回滚步骤，等待用户确认。

新 Worker 建议 rxsend-mods；新 D1 建议 rxsend-mods-db；新 R2 bucket 建议 rxsend-mods-private。创建前检查 Cloudflare 账号现有资源，避免撞名或误绑。

若确实需要 GitHub Actions，新增独立工作流并限制路径为 tools/mods-platform/**；不得改造 .github/workflows/pages.yml。

## 10. 交付要求

完成后输出：

1. 修改/新增文件清单。
2. 主要架构和数据流说明。
3. D1 migration 内容摘要。
4. API 路由清单。
5. Access 身份验证和权限边界。
6. 上传进度、失败重试、恢复机制说明。
7. 已执行测试、通过/失败结果和失败原因。
8. 原 OpenList 回归检查结果。
9. 尚未完成项目与风险。
10. 生产部署所需资源、域名、secrets 和操作清单。

禁止只说“已完成”而不提供测试结果。禁止把本地通过描述成线上已部署。禁止在没有用户授权时操作生产 Cloudflare 资源。

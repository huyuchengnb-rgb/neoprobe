# RXSend 个人作品库

玩家仍在 [NeoProbe 的 RX 栏目](https://s0yor1n.cv/#rx) 浏览。首次打开只加载原资源目录，点击「我的作品」后再加载独立 API。两栏分别保留关键词、分页和浏览位置。原站使用已有的 OpenList 接口、目录和 iframe，所有新管理文件留在本目录。

[本地验收记录](ACCEPTANCE.md) · [发布准备、额度与回滚](DEPLOYMENT.md)

## 未绑定文件存储时

当前生产环境仅启用 D1 草稿管理。管理员可以登录、新建、编辑、预览和归档作品资料。管理列表的 `storageReady` 为 false 时，界面隐藏文件控件并禁用发布，Worker 对文件、版本和发布操作返回 503。公开列表仍只显示已发布作品。只有站点所有者另行授权后才能开通 R2。

## 本地运行

从仓库根目录开始。实测环境为 Windows、Python 3.13、Node 24.21、npm 11.19 和 Chrome。若 Windows 的 python 命令指向商店，可用 py -3.13 代替。

~~~powershell
python tools/build_pages.py --out _site
Set-Location tools/mods-platform
npm ci
npm run migrate
npm run check
npm test
npm run browser
npm run preview
~~~

- [临时管理端](http://127.0.0.1:8788/) 与 [本地玩家页](http://127.0.0.1:8800/#rx) 共用一个 Miniflare 测试实例。预览占用 8787、8788、8800，按 Ctrl+C 停止。测试签名密钥、数据库、对象存储每次重启都会重建。预览服务器仅绑定本机，自动为管理请求签入测试身份，不要转发端口或上传私人资料。测试身份一小时后失效。原站及服务器监控仍可能请求各自的真实数据源。
- 在管理端新建作品，填写标题、小写英文标识和分类，保存草稿。选择或拖入作品包，填写版本号及日志，点击「加入上传队列」。封面同样需要加入队列。刷新后打开同一作品，重新选择原文件并加入队列。确认显示服务端大小后，选定推荐版本，预览并发布。玩家页可按搜索刷新。
- `npm run dev` 独立运行 Wrangler 的本地 D1/R2 与 Worker，不与预览并行。访问 [健康检查](http://127.0.0.1:8787/v1/health)。缺少 Access 配置时 localhost:8787 上的管理页按设计拒绝访问。测试代理和密钥只存在于 tests/，Worker 没有跳过验证的开关。
- `npm run browser` 依赖已构建的 _site 和 dist 及本机 Chrome，可通过 BROWSER_CHANNEL 选择已安装的其他 Playwright Chromium 通道。截图输出在仓库 build/mods-check/。测试使用合成数据和故障注入，真实站点无需改动。

## 目录与数据流

| 文件 | 作用 |
| --- | --- |
| ../../docs/index.html | 唯一玩家端改动。来源切换、独立搜索、筛选、详情、图片预览、下载前检查和快捷键 |
| astro.config.mjs、src/pages/index.astro、src/style.css | 管理端静态页面，构建到本目录 dist/ |
| src/admin.ts、src/client.ts、src/queue.ts | 管理列表、编辑预览、API 客户端、分片进度及会话恢复 |
| worker/index.ts、worker/common.ts | 入口、域名和来源检查、登录验证、限流、请求校验、统一错误 |
| worker/library.ts、worker/uploads.ts、worker/download.ts | 元数据、版本、审核、R2 上传和下载 |
| migrations/0001_library.sql | 首次建表及索引，保留已有资源，不含 DROP 或清表操作 |
| wrangler.toml、tsconfig.json、worker/tsconfig.json | 隔离的本地绑定及 TypeScript 配置 |
| package.json、package-lock.json、.gitignore | 本地工具、锁定依赖及忽略项 |
| tests/runtime.mjs、tests/preview.mjs、tests/api.mjs、tests/browser.mjs | 本地 Access 签名及 JWKS、Miniflare、回环预览、接口和浏览器回归 |

D1 的 `mods` 将标题、简介、分类、标签、游戏、版本、安装和注意事项打包为经过白名单校验的 JSON。编辑写工作副本，发布时通过 D1 batch 同时更新公开副本、封面和推荐版本。`mod_versions` 中的包对象一经完成便不可替换，版本号和日志仅在草稿阶段可编辑。撤回与归档关闭整件作品的访问，重新发布也会恢复以前已发布的历史版本。切换推荐版本不会复原旧版作品介绍或旧封面。仅实现软归档，不提供硬删除。

`upload_sessions` 保存创建者、作品、随机对象键、R2 multipart ID、文件信息、租约、过期时间和状态。`upload_parts` 以会话和片号为联合主键保存 ETag。`admin_audit_logs` 记录操作者、动作、目标及时间。旧封面、未绑定到版本的已完成对象和审计记录保留，清理前须核实引用、备份并单独获批。

## 路由

管理站点根路径及静态资源也必须经过 Access。API 使用统一错误结构 `{"error":{"status":400,"message":"…"}}`，不回显内部错误。写入除分片外均要求 JSON，空操作传 `{}`。列表使用 q、category、sort、page 和 limit，默认每页 12，最多 50，排序可选 updated、title、downloads。管理列表另接受 status 并返回上传配置。

| 方法 | 公共域名路径 | 内容 |
| --- | --- | --- |
| GET | /v1/health | 存活检查，不验证存储可用性 |
| GET | /v1/public/mods | 已发布作品、分类、下载总数 |
| GET | /v1/public/mods/:slug | 详情与已发布版本 |
| GET | /v1/public/mods/:slug/cover | 已发布封面 |
| GET、HEAD | /v1/public/mods/:slug/versions/:version/download | 校验两级发布状态，流式读取单个区间或完整文件 |

| 方法 | 管理域名路径 | 内容 |
| --- | --- | --- |
| GET、POST | /v1/admin/mods | 管理列表、新建草稿 |
| GET、PATCH | /v1/admin/mods/:id | 编辑详情、更新工作副本 |
| GET | /v1/admin/mods/:id/cover | 预览封面 |
| POST | /v1/admin/mods/:id/versions | uploadId、version、changelog 创建草稿版本 |
| PATCH | /v1/admin/mods/:id/versions/:versionId | 修改未发布版本号和日志 |
| POST | /v1/admin/uploads | modId、kind、filename、size、mime、fingerprint 创建会话 |
| GET | /v1/admin/uploads/:id | 当前创建者查看状态、已完成片号 |
| PUT | /v1/admin/uploads/:id/parts/:partNumber | 从 1 开始的二进制分片 |
| POST | /v1/admin/uploads/:id/complete、/abort | 完成并核验或取消 |
| POST | /v1/admin/mods/:id/publish | versionId 指定推荐版本，公开本次资料 |
| POST | /v1/admin/mods/:id/unpublish、/archive | 撤回或归档整件作品 |

## 传输和权限

- 服务端用 jose 和固定团队域名下的 JWKS 验证 Access 应用令牌，检查 RS256 签名、issuer、audience、有效期、应用类型、身份及精确邮箱白名单。管理写入还需同源 Origin。公开 CORS 只回显已配置的玩家来源。管理和公开域名互不提供对方的接口。所有响应禁止缓存，撤回后新请求立刻重新检查 D1。
- JSON 上限 64 KiB。限流绑定每分钟 180 次，公共和管理分开，按分钟变化的客户端摘要只用于限流，不将 IP 写入 D1 或应用日志。平台日志与边缘策略须在上线前独立核查。
- 作品包支持 zip、7z、rar、gma、vpk，封面支持 jpg、jpeg、png、webp、avif。扩展名、MIME、长度、文件头均由服务端复核。二进制不解压、不执行。文件头检查不能替代内容安全检查。
- 默认每片 8 MiB，作品包上限 2 GiB，封面 8 MiB。单队列串行，通过 XHR 计算单件与整体进度、速度和字节数。即使只有一片也使用同一套 R2 multipart 流程。服务端按片读取，完成后核对 R2 head 大小、内容类型、会话及指纹元数据。
- 浏览器逐片计算 SHA-256，再对摘要串计算 SHA-256，用作品、文件名、大小和指纹找回本机保存的会话 ID。它用于辨认重新选择的文件，服务端没有重新计算整包哈希。重试先查 D1，跳过成功分片。创建者邮箱受签名验证。会话有效期 24 小时，新的上传请求会尝试终止最多三个已过期的未完成会话。极端断线可能需要等待最长 15 分钟的写租约到期。
- 下载由 Worker 流式返回，支持 206、416、后缀范围和 If-Range。开始于字节 0 的 GET 原子加一，HEAD 和从中途续传不计数。统计的是下载开始次数。浏览器接管传输后的断网和落盘错误由浏览器报告。

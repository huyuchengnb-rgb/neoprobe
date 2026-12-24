# 部署状态与回滚

2026-12-24，所有者授权发布免费部分，并明确暂不开通 R2。已部署独立 Worker、D1、管理端、Access 邮箱一次性验证码和两个自定义域名。没有开通付费订阅。生产环境不含 FILES 绑定，当前仅支持草稿管理。以下列出完整方案，涉及 R2 的后续步骤仍需单独授权。

**更新现有部署时**，请先核对线上绑定和域名。production.toml.example 是完整方案模板，不能直接用于当前生产环境。沿用已创建的 D1、限流 namespace 和三个 secrets，移除模板中的整个 r2_buckets 数组项，保留两个既有自定义域名并保持 workers.dev 与预览地址关闭。禁止让部署工具自动创建新存储。发布后分别检查公开列表、Access 登录墙、管理列表的 storageReady 及上传禁用状态。

## 资源和权限

| 资源 | 建议配置 | 待确认事项 |
| --- | --- | --- |
| Worker | rxsend-mods，ASSETS 指向本目录 dist，所有请求先走 Worker，关闭 workers.dev 和预览地址 | 目标账户、脚本名无冲突、Workers Scripts 编辑权限 |
| D1 | rxsend-mods-db，DB 绑定独立 ID | 数据区域、D1 编辑和备份权限、迁移审批 |
| R2 | rxsend-mods-private，FILES 绑定 | 私有标准存储、桶管理权限、未完成 multipart 生命周期，禁用 r2.dev 和公开域名 |
| 限流 | LIMIT，独立数字 namespace，每 60 秒 180 次 | 核对现有 namespace，避免复用，评估共享出口和高速上传 |
| 管理域名 | https://admin.rxsend.annorin.com | 全主机 Access 自托管应用，覆盖根路径、静态资源、所有 /v1/admin 路径 |
| 公共域名 | https://api.rxsend.annorin.com | 只提供公开 GET、HEAD 及必要的 OPTIONS，确认没有上级通配 Access 登录墙 |
| 玩家 | https://s0yor1n.cv/#rx | 唯一入口。保留现有 Pages DNS。rxsend.annorin.com 跳转别名本次不启用 |
| 身份 | ACCESS_ISSUER、ACCESS_AUD、ADMIN_EMAILS | 团队 HTTPS 地址无尾斜线、该应用专用 AUD、逗号分隔的管理员完整邮箱，用新 Worker 的 secrets 安全录入 |
| 变更权限 | 仅需要操作时赋予 Access 应用和策略编辑、目标 Zone 的 Workers 路由和域名设置权限 | 确认域名归属、DNS 和证书权限。凭证限目标账户与区域，不索要或复用既有人数链路令牌 |

部署前只读检查已有 Worker、D1、R2、限流命名空间、DNS、证书、Access 应用与策略。名称冲突、主机已被使用或证书不可用时停止并报告。两个建议主机为多级域名，要逐一验证实际证书和 SNI。建立 [Workers Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) 会涉及 DNS 与签证，不能仅根据 [Universal SSL 覆盖范围](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/) 推定已经就绪。

## 授权后操作顺序

1. 记录批准范围、负责人、时间、账号、主机名、成本上限、回滚窗口。留存 Pages 基线和原配置。任何变更都不能触及 rxsend-players、players.s0yor1n.cv、CRON_STATE、旧 Cron、PAGES_DISPATCH_TOKEN、原 Pages 工作流和快照代码。
2. 创建并核验新 D1、私有 R2。复制 production.toml.example 为受忽略的 wrangler.production.toml，填写新 D1 ID 和独立限流 namespace。核对三个 origin，若公共主机变化还要同步 docs/index.html 并重新验收。不要把本地 wrangler.toml 用于远程操作。
3. 创建覆盖整个管理主机的 [Access 自托管应用和 Allow 策略](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)，只放行指定管理员，不设置 Bypass。核对 [应用 JWT 和团队公钥](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)。Worker 不使用 R2 S3 密钥，不将任何 JWT 或密钥传给管理脚本。
4. 执行本地构建、类型检查和回归。记录 D1 迁移前导出及恢复点，只对经核准的新数据库应用 migrations/0001_library.sql。核查五张表和索引。先部署无公网入口的独立 Worker 并安全配置三个 secrets，再在已批准的两个主机启用绑定。保留 run_worker_first，阻止静态资源跳过校验。配置日志或追踪前核查 IP、请求头、URL 和身份隐私，避免记录令牌和下载签名。
5. 用未登录浏览器、错误账号及指定管理员分别测试根页面、静态文件、所有管理读写路径和公开 API。确认公开域名无法访问管理端，管理员域名有 Access 验证，公开健康检查无需登录。用自有测试包验证失败重试、刷新恢复、发布、跨域下载、206、撤回、归档和历史版本，确认桶不能匿名访问。
6. 在授权范围内再发布前端。复测原目录、公告、下载、iframe、深浅主题、手机、导航、人数与快照更新。记录实际 Worker 版本、D1 恢复点、资源清单和验收时间。没有新增发布工作流。

## 成本评估

- 计费按账号实际计划与其他项目共享额度核算。参照 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) 和 [定价](https://developers.cloudflare.com/workers/platform/pricing/)，Free 每天 10 万次请求、每次 10 ms CPU。管理静态资源也走 Worker，需实测 JWT、D1 和上传 CPU。若计划不够先报告，不能自动升级。
- [D1 计费](https://developers.cloudflare.com/d1/platform/pricing/) 的免费额度含每天读 500 万行、写 10 万行。关键词搜索、排序、分类聚合会扫描行，分片租约、审计及下载计数增加写入。
- [R2 标准存储](https://developers.cloudflare.com/r2/pricing/) 每月免费额度含 10 GB-month、100 万次 A 类和 1,000 万次 B 类操作。2 GiB 包需 256 次上传分片，另计创建和完成操作。下载预检、对象核验、读取和图片浏览也耗用操作。每个历史包和旧封面都继续占用存储。上线前重新核对价格、Access 席位、证书和账号剩余额度。
- 分片设计依据 [Workers multipart](https://developers.cloudflare.com/r2/api/workers/workers-multipart-usage/)、[上传限制](https://developers.cloudflare.com/r2/objects/upload-objects/) 和 [预签名 URL 支持范围](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)。8 MiB 高于非末片 5 MiB 下限，低于常规 Free/Pro 请求体 100 MB 上限。本地验证到 32 MiB，2 GiB 为配置上限。上线前须实测目标网络的吞吐、丢包、限流和 Access 会话续期。

## 备份与回滚

- 每次变更前导出 D1 并记录 [Time Travel 恢复点](https://developers.cloudflare.com/d1/reference/time-travel/)，在独立受控位置备份私有 R2 对象和键、大小、ETag 清单，抽查恢复。D1 快照无法恢复丢失的 R2 数据。
- 单件文件问题可立即撤回整件作品。改推荐版本仍允许下载已发布的旧包，敏感文件不能仅靠切换推荐版本处理。
- 页面故障仅回退个人作品栏目对应改动，按原流程重新发布 Pages。必要时关闭新域名入口或将新应用设为拒绝访问。不得改旧 Worker、旧 DNS 和 Cron。
- 回退到兼容的 [独立 Worker 版本](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)，首次发布无旧版本时保持入口关闭。Worker 回退不会同时还原 D1 或 R2。涉及数据恢复需另行批准，在隔离副本核对全部引用后再切换，保留事故数据和审计。

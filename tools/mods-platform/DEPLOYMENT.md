# RXSend 作品库部署与回滚

本次沿用已批准的两个自定义域名，不开通 R2 或任何付费计划。原站、人数 Worker、KV、定时任务和 Pages 构建流程均沿用现有配置。

## 部署清单

| 组件 | 配置 |
| --- | --- |
| Worker | rxsend-mods，ASSETS 绑定 dist，run_worker_first 开启，关闭 workers.dev 与预览 URL |
| D1 | rxsend-mods-db，DB 绑定独立数据库，按顺序应用 migrations 目录的 0001 至 0003 |
| 限流 | LIMIT 使用独立 namespace，每分钟 180 次，管理和公开分别计数 |
| 管理站 | [mods-admin.s0yor1n.cv](https://mods-admin.s0yor1n.cv/) 全主机启用 Access，仅已确认的管理员邮箱通过一次性验证码登录 |
| 玩家 | [原站 RX 栏目](https://s0yor1n.cv/#rx) 读取 [公共 API](https://mods-api.s0yor1n.cv/v1/public/mods) |
| 身份配置 | Worker Secrets 中的 ACCESS_ISSUER、ACCESS_AUD、ADMIN_EMAILS。团队 HTTPS 地址不带尾斜线，AUD 限本应用，邮箱精确匹配 |
| 存储 | [rxsend-mods-assets](https://github.com/huyuchengnb-rgb/rxsend-mods-assets) 保持公开，GitHub 发行草稿仅仓库有相应权限者可见。需允许将已发布的 Release 转回草稿 |

## 启用或轮换授权

1. 在 [GitHub 细粒度令牌设置](https://github.com/settings/personal-access-tokens/new) 中选仓库所有者，只授权 rxsend-mods-assets，Contents 设为 Read and write，保留自动授予的 Metadata 读取。设置到期日，记录轮换时间。
2. 在 Cloudflare Workers & Pages 打开 rxsend-mods 的生产设置。在 Variables and Secrets 新增或编辑 **Secret** 类型的 `RELEASES_TOKEN`，粘贴后保存并 Deploy。不要把值放进聊天、GitHub 仓库、前端、日志或明文变量。
3. 仅检查密钥名称和类型。刷新后台，验证实际创建、上传、发布、下载、撤回。令牌错误、过期或权限不足时，即使控件可见也可能操作失败。轮换成功后撤销旧令牌。若发现异常公开附件，立即检查 GitHub 发行版状态。

## 更新 Worker

先核对账号、生产绑定、[Access 策略](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/) 和两个主机的 TLS。保留现有被忽略的 wrangler.production.toml，或根据 production.toml.example 填入已核对的 D1 ID 和限流 namespace。不要提交生产配置。先备份 D1 并记录当前 Worker 版本与 [D1 恢复点](https://developers.cloudflare.com/d1/reference/time-travel/)。从本目录执行以下命令，浏览器回归需先构建仓库根目录 _site。

~~~powershell
npm ci
npm run check
npm test
npm run browser
$config = 'wrangler.production.toml'
npx wrangler secret list --config $config
npx wrangler d1 migrations list DB --remote --config $config
npx wrangler deploy --dry-run --config $config --no-autoconfig
npx wrangler d1 migrations apply DB --remote --config $config
npx wrangler deploy --config $config --no-autoconfig
~~~

部署后检查实际流量版本、两个域名、公开接口、管理 Access 拦截、允许账号登录及上传到撤回全流程。`/v1/health` 只表示服务存活。再回归原目录、iframe、导航和手机布局。操作不应更改原站 DNS、人数服务或工作流。

## 限额与回滚

- [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) 单个附件须小于 2 GiB。多片上传需消耗额外的 [GitHub API 请求](https://docs.github.com/en/rest/releases/assets)。账号共享 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) 与 [D1 额度](https://developers.cloudflare.com/d1/platform/pricing/)。上传合并、批量恢复历史版本和频繁读取封面需关注 CPU、请求大小、子请求数和 API 限流。接近上限的包需另行实测，不能保证所有网络都能传完。
- 单个包有问题时先撤回作品，确认站内下载入口失效、作品从公开列表消失，并核对 GitHub 发行版已转回草稿。旧直链可能命中缓存，须用新请求复查。切换推荐版本不会隐藏历史版本。对外发布过的内容无法保证从所有副本中撤回。
- Worker 故障可按 [版本回滚](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) 切回兼容版本，先核对密钥和数据库结构。旧的资料版 Worker 不支持 GitHub 下载，已有公开作品时须先处理发行状态。D1 迁移是增量式，回退代码不要删表。D1 备份无法恢复 GitHub 附件，需单独保留原件和摘要。数据恢复前在隔离副本核对引用，另行确认后操作。

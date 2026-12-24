# 本地验收记录 · 2026-12-24

[任务书](https://github.com/huyuchengnb-rgb/neoprobe/blob/docs/rxsend-resource-platform-a/planning/rxsend-resource-platform-codex-taskbook.md) 与 [方案 A 规格](https://github.com/huyuchengnb-rgb/neoprobe/blob/docs/rxsend-resource-platform-a/planning/rxsend-resource-platform-spec.md) 位于文档分支。按权威规格将生产发布留待明确授权。

## 基线与变更范围

- 本地目录 D:/workbuddy/neoprobe。初始 main 和远端 main 同为 337cbe8，工作区干净，无同名分支。从 main 创建 feature/rxsend-personal-r2-library。
- 阅读 README、两个 HTML 入口、原测试、Pages 工作流、构建脚本、人数 Worker 和 Wrangler 配置。tools/build_pages.py 复制 docs 静态文件到 _site，再插入预览和 data/state.json。
- 原 #rx 仍由 switchView 首次调用 rxLoadSettings 和 rxLoadDir。rx-search、rx-crumbs、rx-tbody、rx-more、rx-readme、rx-native、rx-embed、rx-frame 和公告保留。rxPost、rxGlobalSearch、rxResolveFileUrl、rxRender、路径签名、原站视图和新窗口兜底均保留。
- 与 main 对比，RX_ORIGIN 至原站视图事件处理末尾的 15,196 个字符完全相同。原 RX 相关 ID 顺序与内容一致，静态页面无重复 ID。仅改 docs/index.html，新增 tools/mods-platform/，详见 [模块说明](README.md) 和 [生产模板](production.toml.example)。桌面资源、原人数 Worker 和配置、工作流、构建与旧测试无改动。

## 实测结果

| 项目 | 结果 |
| --- | --- |
| Python 基线与回归 | unittest discover -s tests -v，改前改后均 137 项通过。系统 python 别名指向商店，改用已安装的 Python 3.13，仅临时调整进程 PATH |
| Node 基线与回归 | 指定的 test_web_latency.cjs 与 test_round_events.cjs 改前改后均 9 项通过。扩展至现有全部 cjs 和 mjs 共 39 项通过，含上述 9 项 |
| Pages | python tools/build_pages.py --out _site 成功，最终一次快照 17/17 可达。Chrome 从本地 HTTP 服务读取构建产物 |
| Wrangler 4.177.0 | 本地 D1 首次迁移成功。独立启动后健康检查和作品列表均 200。未配置真实 secrets，管理主页按设计 401 |
| 管理端与 Worker | Astro 静态构建、Wrangler 生成类型、两套 TypeScript 检查通过。npm audit 最终报告 0 个已知漏洞，锁定 css-what 和 domutils 的修复版本，升级 Astro 时应重新评估 |
| Miniflare 集成 | 6 组通过，包含不绑定 R2 时的草稿操作和上传、发布拦截，使用本地 workerd、D1、R2、Static Assets 以及临时签名的测试 JWT 和模拟 JWKS |
| Chrome | 1 条端到端流程通过，覆盖创建、上传中断、刷新补传、拖入封面、草稿预览、发布、浏览、搜索、分类、排序、下载、离线隔离、导航和主题。管理页测试到 375 px，玩家页测试 320、375、768 px 和桌面 |
| 静态检查 | git diff --check 通过，未创建第二套公开站点，管理产物不在 docs 或 _site 下 |

接口覆盖错误签名、过期、issuer、audience、邮箱、未登录、跨管理员、来源限制、请求大小、类型、文件头、取消、会话过期、分片补传、版本编辑与锁定、封面草稿隔离、分页、审计、发布与撤回、归档、历史版本以及下载计数。32 MiB 测试对象拆成四片，按流消费并核对长度。单区间、后缀区间和无效范围均测试。另用 8 MiB + 1 KiB 的浏览器测试文件在第二片注入失败，刷新后记录片号 1、2、2，最终下载与原文件逐字节一致。

OpenList 浏览器回归使用固定响应以便稳定模拟分页和断网。测试目录进入、面包屑、当前过滤、全站搜索、公告、目录说明、加载更多、复制地址、下载目标、iframe、两栏反复切换、各自的 / 快捷键和双向故障隔离。另行只读抽查真实 settings、根目录、子目录、搜索和文件解析。搜索返回路径含 /root/RX，直接传入原始路径时业务码 500，按现有 rxNormParent 清理后返回 200 及下载地址。未下载真实 OpenList 文件。首次浏览器测试在主题动画中途改窗口触发 Chrome 过渡中断，等待现有动画结束后通过。

## 本地阶段的验收边界

- 本机合成包用于传输测试，未解压或安装。浏览器预览验证的是界面流程，未在真机、真实 Access 账户、生产 R2 或真实大文件网络环境验收。原导航有切换回归，未实际进服、挤服或验证第三方 iframe 内全部交互。
- 上述记录针对最初的本地阶段。后续获准上线的范围和限制见 [发布说明](DEPLOYMENT.md)。
- 本地日志和截图位于仓库 build/mods-check/，该目录不纳入 Git。

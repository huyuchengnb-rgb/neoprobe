<div align="center">

<img src="assets/rxsend.png" alt="rxsend整合器 Logo" width="72" height="72" />

# rxsend整合器

**Garry's Mod / Source 服务器监控与自动挤服**

[**打开网页版**](https://s0yor1n.cv/)　·　[**下载 Windows 桌面版 v1.19.1**](https://github.com/huyuchengnb-rgb/neoprobe/releases/latest)　·　[GOC 奇术终端](https://s0yor1n.cv/#goc)　·　[O4 小游戏练习](https://s0yor1n.cv/#o4)　·　[RX 美化资源站](https://s0yor1n.cv/#rx)　·　[RX Wiki](https://s0yor1n.cv/#wiki)　·　[MIO 服规](https://s0yor1n.cv/#rules)

</div>

打开[服务器列表](https://s0yor1n.cv/)，选择 **有空位**，按人数、地图或延迟挑服。列表显示回合模式、剩余时间和战局事件。窄窗口下服名和地图名会自动换行，服号、测试服名称和附属标记均可直接查看。点击 **详情** 可查看事件图标、玩家名单和服务器规则。

桌面版可将鼠标悬停在战局事件图标上查看名称，点击服务器行可展开大图与中文名称。桌面版和网页版按 Neobreach 2.0.0.5 的事件表显示 52 个事件，共用 20 张图标。遇到未收录事件时保留事件标识并显示通用图标。

[![rxsend整合器 网页版预览，包含服务器人数、估算延迟、回合模式和战局事件](assets/web-preview.png)](https://s0yor1n.cv/)

*上图是界面截图。点击图片查看最新数据。*

从 NeoProbe 升级时，先退出旧版，再打开新程序。原有服务器清单、窗口位置和偏好设置会继续使用。

## 选择使用方式

| 想做什么 | 如何使用 | 数据来源 |
| --- | --- | --- |
| 直接看服、估算延迟 | 打开[网页版](https://s0yor1n.cv/)，无需安装程序或授权本地网络 | 浏览器估算延迟，人数和空位约每 30 秒独立更新 |
| 在网页看本机实测延迟 | 运行桌面版，在网页选择 **本机桥接 → 桌面实测**，允许浏览器访问本地网络 | 本机向公开游戏服发送 A2S 查询，网页读取测量结果 |
| 满服时自动尝试进服 | 在[桌面版](https://github.com/huyuchengnb-rgb/neoprobe/releases/latest)点击 **挤服**，或使用下方的完整桥接 | 默认每 **0.5 秒**探测一次，刚从满员降下来时立即请求连接。预启动游戏后，收到满员或超时反馈可自动继续等位 |

网页也支持点击 **挤服** 守候空位。网页守候只在收到开始排队后采集的新人数时检查空位，无法保证进服时仍有空位。挤服期间可以切到 [GOC 训练](https://s0yor1n.cv/#goc) 、[O4 练习](https://s0yor1n.cv/#o4)、[RX 资源](https://s0yor1n.cv/#rx) 或 [RX Wiki](https://s0yor1n.cv/#wiki)，队列仍会运行。

**网页版人数来源**　页面可见且未连接完整本机桥接时，浏览器约每 30 秒读取一次[独立人数服务](https://players.s0yor1n.cv/v1/players)。服务通过 [QGS 公开接口](https://api.qgshosting.com/index.html) 按需查询 13 台公开服务器，同一边缘节点缓存 30 秒。页面用服务端响应时间校时，缓存命中不会延长读数有效期。每台服务器优先显示较新的读数，独立查询结果有效期为 2 分钟，站点快照有效期为 15 分钟。两者均无效时显示“—”，不计入空位或满员。详情中的昵称名单仍来自单独采集的快照，时间可能不同。

维护公开服列表时，请同步更新 `neoprobe/public_servers.py` 与 `tools/population/worker.mjs` 中的地址，并单独部署 Cloudflare Worker `rxsend-players`。

### 如何看延迟

- **≈65 ms** 表示纯网页估算。第一次请求用于预热，随后至少采样两次。两次结果相差超过 50% 时，页面会等第三次采样。游戏内延迟可能不同。
- **65 ms** 表示本机 UDP 实测。要恢复网页估算，选择 **本机桥接 → 纯网页估算**。
- **—** 表示暂时没有可用数据。采样不足、样本过期、服务器离线或改用自定义回合接口时，网页不会显示估算值。

<details>
<summary>网页估算的计算方法</summary>

页面用近 45 秒内最多 5 次默认回合接口请求的首包时间中位数作基准。偶数个样本取较低的中间值，结果按 5 毫秒取整。首包时间包含接口处理耗时，HTTP 与游戏 UDP 也可能走不同线路。

30 分钟内的快照只提供各服相对同批在线服中位数的差值。剔除异常值，修正量超过浏览器基准四分之一时忽略。快照缺少有效差值时，多台服务器可能显示相同估值。

</details>

### 在网页控制本机实时挤服

在程序所在目录执行以下命令。只下载了单文件版时，下载页显示的文件名是 `rxsend.exe`，它就是 `rxsend整合器.exe`，重命名与否都不影响使用。然后打开[网页版](https://s0yor1n.cv/)，选择 **本机桥接 → 连接并同步**。只看网页估算时无需运行此命令。

```powershell
.\rxsend整合器.exe --serve --cors-origin https://s0yor1n.cv
```

---

## 快速开始

### 1. Windows 桌面软件版（推荐日常使用）

1. 前往 [GitHub Releases](https://github.com/huyuchengnb-rgb/neoprobe/releases/latest) 下载并解压 **Windows 完整包**（下载页显示为 `rxsend-1.19.1-win64.zip`，解压后即 `rxsend整合器` 全套）。
2. 双击 `rxsend整合器.exe`。也可以只下载单文件版（下载页显示为 `rxsend.exe`），两个文件的内容相同。
3. 关闭窗口即完全退出，后台不驻留进程；重复双击会自动激活已打开的窗口。

### 2. Python 源码与 CLI 命令行

```bash
# 1) 打开原生桌面窗口（推荐；打包后的 rxsend整合器.exe 双击默认就是此模式）
python -m neoprobe --desktop

# 2) 或者启动本地 Web 面板，通过浏览器访问 http://127.0.0.1:8777/
python -m neoprobe --serve

# 3) 查单台服务器（默认含 status.php 对局回合阶段 / 剩余时间 / 剩余局数）
python -m neoprobe 1.2.3.4:27015

# 4) 带玩家列表和服务器规则（A2S_PLAYER + A2S_RULES）
python -m neoprobe 1.2.3.4:27015 --players --rules

# 5) 一次并发查多台服务器（结果对齐成表格）
python -m neoprobe a.com:27015 b.com:27016 202.189.23.252:27045

# 6) 启动游戏并直接进服（--dry-run 只打印命令不真启动）
python -m neoprobe --launch 1.2.3.4:27015 --dry-run
python -m neoprobe --launch 1.2.3.4:27015

# 7) 自动挤服：满员时持续探测，满员转为空位时立即发起连接
python -m neoprobe --queue 43.249.193.77:27076 --dry-run
python -m neoprobe --queue 43.249.193.77:27076

# 8) 查询本机 Steam 账号身份（是否 VIP、到期天数）
python -m neoprobe --vip

# 9) 终端持续监控（每 5 秒刷新一次）或把收藏列表导出为 JSON
python -m neoprobe 202.189.23.252:27045 -w 5
python -m neoprobe --list --json

# 10) 一键导出可分发成品（exe + pyz + 使用说明 + zip）
python tools/release.py
```

> **本机端口**。桌面管理接口使用随机回环端口。窗口运行时还会在 `127.0.0.1:8778/api/latency` 提供公开服延迟缓存和暂停状态，仅允许 `https://s0yor1n.cv`、`https://huyuchengnb-rgb.github.io` 和 `http://127.0.0.1:8800` 本地预览读取，无法指定探测目标或操作排队。端口被占用时桌面功能照常运行。完整桥接需单独使用 `--serve` 和来源白名单，默认端口为 8777。

---

## 面板功能一览

- **多格式地址添加**：支持直接粘贴 `1.2.3.4:27015`、`play.example.com:27015`、`[2001:db8::1]:27015` 或 `steam://connect/1.2.3.4:27015`。
- **批量导入与在线目录同步**：支持一行一个或逗号分隔批量添加（自动去重），同时支持从 `server_catalog.php` 自动合并社区新增服务器。
- **实时 A2S 状态**：在线/离线、人数 `X/Y`、本机真实延迟（多次采样取最优 RTT）、当前地图、Gamemode、VAC 状态。
- **回合与倒计时列**：显示回合阶段 + 本地走秒倒计时 + 剩余局数；已收录但未开局的服显示「空闲 · 无对局」；`status.php` 未收录但把状态写进服务器名的服（n!n 四台）解析名称显示并标注「名称」；确实没有数据的服如实显示「未上报 / `—`」并提供空位节奏与本图持续时长参考。
- **展开服务器详情**：查看游戏模式、当前回合模式与战局事件，以及在线玩家、服务器规则和进服命令。回合模式与事件随 `status.php` 更新，过期后清除。
- **一键进服与自动挤服**：未满员显示「进服」（直接拉起 GMod 并 `+connect`），满员自动变为「挤服」（顶部横幅显示人数、探测次数和等待时长，确认空位后自动发起连接）。
- **GOC 奇术终端（训练模式）**：顶栏一键切换，内置能量校准、西蒙符印、密码破解、符文转轮 4 关训练与考试计时及背景音乐。
- **O4 小游戏练习**可从奇术终端或补习班首页进入，在线打开[作者的练习页](https://bairen048-design.github.io/RXSEND/o4.html)。点击「返回奇术终端」可回到本地四关。
- **[MIO 服规](https://s0yor1n.cv/#rules)** 从顶栏或 RX 美化资源站打开，直接在面板内阅读[原始协作文档](https://www.kdocs.cn/l/cgGHaGrTnZvj)。同一文档内的修订由金山文档实时同步，切换分区保留阅读位置。首次访问若出现协作邀请，可关闭弹窗继续查看。断网后可查看「美化包提示」，联网后可重新加载。
- 根据 MIO 服 [0.7.9.7 更新公告](https://www.kdocs.cn/l/cdFj0kIcjmUO)，自 2027 年 1 月 1 日起，禁用瞄具、人事主管和脚步声美化包，一经发现视为作弊。允许瞄具换色，但不得通过瞄具获得优势。完整规定以在线服规为准。
- 若管理组换用了全新分享链接，维护者可更新 [服规文档配置](docs/assets/mio-source.json) 的分享 ID。两端进入服规、恢复联网、手动重载和阅读期间每 5 分钟都会检查配置。配置只支持金山文档分享 ID，不承载正文。
- **RX Wiki**在顶栏直接打开 [MIO 服档案库](https://mio.jamvtblive.cn/)，可跳转到开局阵营、5K、事件、物品和站点导航。切回服务器列表再打开 Wiki 会保留当前页面。两个在线页面均在首次打开时加载，无法嵌入时可点击「打开原站」。
- **RX 美化资源站**：顶栏一键切换，默认「本站资源」列出已发布作品、封面、详情和下载（桌面版经本机服务转发公开作品库 API），「社区美化包目录」直连 `rx.l1ght.xyz` OpenList 接口，支持目录树浏览、当前目录过滤、全站搜索、目录说明查看、一键下载、复制直链与原站视图切换。
- **游戏状态与身份标签**：顶栏实时显示本机 GMod 路径与运行状态（找不到时可手动指定）；右上角显示 `VIP` / `普通用户` 身份标签与剩余天数。
- **自动刷新、排序与过滤**：支持 5/10/15/30/60 秒刷新档位或手动暂停；支持按表头（名称/地图/人数/延迟/模式）排序与关键词实时过滤。
- **本地数据持久化**：保存在 `%LOCALAPPDATA%\NeoProbe\` 下（删除该目录即可恢复初始设置）：
  - `servers.json`：服务器监控清单与配置
  - `window.json`：桌面窗口大小与位置记忆
  - `webview\`：界面排序、筛选等本地偏好
  - `desktop.log`：桌面窗口运行与排障日志

---

## 命令行参数

| 参数 | 说明 |
| --- | --- |
| `ADDR...` | 一个或多个服务器地址 |
| `-p, --players` | 附加查询玩家列表（`A2S_PLAYER`） |
| `-r, --rules` | 附加查询服务器规则（`A2S_RULES`） |
| `-j, --json` | JSON 格式输出，方便接入脚本 |
| `-t, --timeout` | 单次请求超时秒数，默认 `1` |
| `-n, --samples` | `A2S_INFO` 采样次数，取最快 RTT，默认 `2` |
| `--retries` | 失败后的短重试次数，默认 `3`（满载服务器易丢 UDP 包） |
| `-w, --watch SEC` | 按指定秒数循环刷新（终端实时监控） |
| `--desktop` | 打开原生 WebView2 桌面窗口（双击 `rxsend整合器.exe` 的默认行为，不开浏览器） |
| `--debug-window` | 在桌面窗口中启用开发者工具（排查界面问题） |
| `--serve` | 启动本地 Web 面板（浏览器模式） |
| `--host` / `--port` | 本地 Web 面板监听地址与端口，默认 `127.0.0.1:8777` |
| `--cors-origin URL` | 允许跨域访问本地 API 的来源（供 GitHub Pages 在线版桥接），可多次指定 |
| `--no-browser` | `--serve` 启动面板时不自动打开浏览器 |
| `--add ADDR...` | 仅向收藏列表添加服务器，不执行查询 |
| `--list` | 查询收藏列表中的全部服务器 |
| `--data-dir DIR` | 自定义数据存储目录（默认 `%LOCALAPPDATA%\NeoProbe`） |
| `--no-rounds` | 不查询回合状态 |
| `--rounds-api URL` | 回合接口地址，默认使用原启动器同款 `status.php` |
| `--gmod PATH` | 手动指定 Garry's Mod 目录或 `gmod.exe` 路径，跳过自动探测 |
| `--launch [ADDR]` | 启动游戏；附带服务器地址则直接连服 |
| `--dry-run` | 仅打印将要执行的启动命令，不实际拉起进程 |
| `--vip` | 查询本机 Steam 账号身份（是否 VIP、到期天数） |
| `--vip-expire DATE` | 登记本地 VIP 到期日（`YYYY-MM-DD`），传入空字符串 `""` 清除 |
| `--vip-api URL` | 自定义身份接口地址，默认由 `--rounds-api` 推导 |
| `--queue ADDR` | 自动挤服：持续监视满员服务器，确认空位后自动进服 |
| `--queue-interval SEC` | 挤服 UDP 探测间隔秒数，默认及最小值为 `0.5` |
| `--game` | 仅打印本机 Garry's Mod 与 Steam 的检测结果 |

---

## 核心机制详解

### 1. 对局回合信息与倒计时

社区回合接口 `status.php` 返回全局回合快照，按 `ip:port` 匹配：

```json
{"server_time": 1794631318, "servers": [
  {"ip": "202.189.21.228", "port": 31284, "rounds_left": -1,
   "round_time_left": -1, "round_phase": "空闲", "updated_at": 1794631318}]}
```

- **时间差补偿**：`round_time_left` 是服务端数据生成时刻的剩余秒数，客户端按 `server_time - updated_at` 自动扣除传输与缓存延迟（上限 300 秒，与原启动器一致）。
- **本地走秒与限流退避**：面板每 10 秒拉取一次，拿到数据后由前端本地时钟按秒递减，不再高频重复请求（原版每 2 秒轮询一次，单客户端每小时高达 1800 次请求）。该接口设有 **1 次/秒限流**，命中 `{"error": "rate limit exceeded", "retry_after": N}` 时客户端严格按 `retry_after` 自动退避。
- **在线目录同步**：自动从 `server_catalog.php` 同步社区服务器列表，新服上线后重启面板即可自动合入。
- **多级回退与自建上报套件**：
  - **代理 / VPN 注意**：回合接口在境内，浏览器若走系统代理会被绕到境外导致连接被关闭（回合与战局事件全部不显示）。把 `neomio.nigigasaki.live` 加入代理的直连（DIRECT）规则后刷新即可。桌面版对社区接口（回合 / 目录 / 身份）已显式直连，不受系统代理影响。
  - 正在游玩的服务器可通过本机客户端探针（`neoprobe_rounds.json`）读取实测回合（列表标注「本机」）。
  - `status.php` 未收录的 n!n 服把「剩余MM:SS / 回合N」写进了 A2S 服务器名，面板从名称解析出倒计时与剩余局数（标注「名称」，随人数刷新；解析规则见 `neoprobe/rounds.py` 的 `parse_name_rounds` 与 `docs/assets/round-name.js`）。
  - 其余未接入 `status.php` 的服务器，详情面板会自动提取 `A2S_RULES` 中的回合参数（单局时长 / 准备阶段 / 回合结束 / 总局数上限），并统计实测**空位节奏**（平均多久空出一次位置）与**本图已持续时间**。
  - 仓库随附服务端上报插件 `tools/gmod/neoprobe_reporter.lua` 与接收端 `tools/server/rounds.php`，服主部署后将面板回合接口指向 `rounds.php` 即可获得完整回合倒计时。

### 2. 游戏定位与启动机制

严格对齐原启动器 `LaunchService` 行为，通过注册表（`HKLM\SOFTWARE\WOW6432Node\Valve\Steam` / `HKCU\Software\Valve\Steam`）结合 `libraryfolders.vdf` 自动跨盘定位 Steam 库目录：

| 当前本机状态 | 执行行为 |
| --- | --- |
| 游戏已在运行 + 指定了服务器 | 调用 `steam://rungame/4000/<token>/+connect ip:port` 让 Steam 直接切服 |
| 游戏未运行，已定位到 `gmod.exe` | 直接拉起进程，传参 `-steam -game garrysmod +connect ip:port`，注入环境变量 `SteamAppId=4000` |
| Steam 客户端未启动 | 先拉起 Steam 客户端，提示完成登录后再次点击 |
| 未找到 Garry's Mod | 报错并提示手动指定路径（可在面板顶部「游戏状态」栏直接填写） |

### 3. 本机实时挤服与原版加分

1. 需要专属加分时，点击 **启动原版**，在 Neobreach 中确认 Steam 身份并保持它运行。整合器只检查原版进程，无法确认登录或积分到账。奖励由原版与服务器处理。
2. 登录 Steam 后点击 **预启动游戏**，等游戏进入主菜单。此入口为本次启动添加 `-condebug`，控制台输出会保存在本机 `garrysmod/console.log`，可能包含聊天信息。如果游戏已经运行，可点 **复制日志命令**，在游戏控制台执行 `con_logfile console.log`。普通的 **启动游戏** 按钮不改日志选项。
3. 点击满员服的 **挤服**。同一时间只跟踪一个目标，默认每 0.5 秒探测一次。上一条有效响应在 1.5 秒内、人数已满且容量未变时，发现空位立即连接。首次查询就有空位或样本不连续时，仍隔 100 毫秒复核。
4. 已在运行的游戏通过 Steam 接到切服请求后，整合器仅在本机读取该次请求之后的新增日志。识别到目标服明确返回满员或连接超时后，分别等待 2、4、6 秒再重新探测，最多发起 4 次连接。预留位、其他拒绝、切服和取消会停止重试。点击 **停止重试** 不会断开游戏。

未启用日志或未收到可识别反馈时，面板显示 **已发送请求**，不再自动发送连接。若仍然满员，可点 **仍然满员，继续挤服**。**游戏已连接** 表示客户端报告已连接至目标地址，后续加载、入场和加分仍取决于服务器。纯网页守候使用近期人数读数，完整桥接可使用本机排队。

### 4. 身份 / VIP 查询与排查记录

原启动器登录后请求 `identity.php?steamid64=...`，将返回的 `identity` 显示为身份信息，并在包含 `"普通用户"` 时触发预留位提醒。rxsend整合器 完整保留该判定逻辑并拆解字段展示。

**实测 `identity.php` 服务端返回**（仅含以下 4 个字段，无到期时间）：

```json
{"steamid64":"7656119...","is_admin":false,"is_vip":true,"identity":"VIP"}
```

为此 rxsend整合器 设计了兼容性与本地补充方案：

1. **自动识别未来扩展字段**：若服务端后续新增 `vip_expire` / `expires_at` / `vip_until` / `days_left` 等字段（含嵌套结构），或在 `identity` 文本中附带 `"至 2026-12-01"` / `"剩 30 天"`，客户端会自动解析并计算剩余天数。
2. **如实展示与本地到期日登记**：当服务端未返回到期字段时，界面如实标注「服务端未提供」，并提供**本地登记到期日**功能（手动填写后自动倒数，明确标注「本地记录（手动填写）」，绝不伪装成服务端数据）。
3. **支持自定义身份接口**：可通过 `--vip-api URL` 或面板「设置身份接口」随时切换至其他返回到期时间的后台接口。
4. **SteamID64 定位与限流保护**：优先读取 Steam 目录 `config/loginusers.vdf` 中最近登录账号（`MostRecent` 优先，其次取最大时间戳），回退读取注册表 `HKCU\Software\Valve\Steam\ActiveProcess\ActiveUser`。鉴于 `identity.php` 同样存在 **1 次/秒限流**，身份结果本地缓存 5 分钟、后台每 10 分钟刷新一次。

<details>
<summary><b>附：VIP 到期时间接口排查记录（点击展开）</b></summary>

按「不侵入游戏进程」原则排查过的全部客户端可见途径：

| 排查途径 | 实测结果 |
| --- | --- |
| `identity.php` 原样返回 | 仅 4 个基础字段，无到期时间 |
| `identity.php?detail=1` / `?full=1` / `?fields=...` | 仍为同一 4 字段（高频请求返回 429） |
| `vip.php` / `membership.php` / `user.php` / `profile.php` / `vip_info.php` | 全部 404 |
| HTTP 响应头 | 无自定义扩展字段 |
| 站点根目录 | 仅为更新器下载页 |
| 启动器内置捐赠页 / 规则页（kdocs） | 需 WPS 账号登录 |
| 客户端创意工坊合集（286 项）与本地 `addons` | 均为模型/内容包，无 VIP 逻辑插件 |
| 服务端下发的客户端 Lua 缓存（7672 个文件） | 二进制格式，不可读 |
| 兑换服 396 条 `A2S_RULES` | 无相关 URL 或到期提示 |
| 域名子域枚举 | 本地代理解析为 fake-IP（`198.18.x.x`），无额外子站 |
| FastDL（`/fastdl/` 等常见路径） | 404 |

**结论**：VIP 到期时间不存在于任何客户端可见的公开 HTTP/A2S 接口中（可能仅存于服务端内部数据库或游戏内 ULX/点券面板）。因此客户端如实显示「服务端未提供」并开放本地登记与字段自适应。

</details>

---

## 性能优化与原启动器对比

### 性能优化指标

v1.17.0 面板使用 `/api/state?view=panel&since=…` 一次请求检查版本并取得更新，省去面板不使用的历史记录。普通 `/api/state` 仍包含历史记录。两端复用未变化的服务器行，媒体文件按需分块读取。

下表为早期版本的历史测试数据。

| 指标 | 优化前 | 当前表现 | 核心优化手段 |
| --- | --- | --- | --- |
| **CLI 冷启动（`-V`，含 site 开销）** | 631 ms | **382 ms** | 移除 `dataclasses`（避免连带导入 `inspect`/`enum` 耗时 ≈90ms），`urllib` / `webbrowser` / `pkgutil` 改为按需函数内导入（省 ≈130ms） |
| **每秒轮询网络载荷** | 9.7 KB/s | **24 B/s** | 新增轻量心跳接口 `/api/pulse`（仅返回 `{"ok":true,"rev":[10,0]}`），版本号变化时才拉取 `/api/state` 全量快照 |
| **全量快照 JSON 序列化** | 0.11 ms/次（每秒触发） | **0 ms（命中缓存）** | 状态未变更时直接复用上一次序列化好的 `bytes` |
| **本机游戏进程检测** | 10 ms（每 2 秒阻塞 HTTP 线程） | **0.7 ms（移出请求路径）** | 缓存 `gmod.exe` PID，常规探活用 `OpenProcess + GetExitCodeProcess`（≈30 µs）；仅在启动/退出时于后台线程执行 `CreateToolhelp32Snapshot` 全量枚举（≈7 ms） |
| **空闲 CPU（3 页面同时轮询）** | 0.90% 单核 | **0.68% 单核** | `/api/pulse` 轻量心跳 + 后台 PID 快路径探活 + `HTTP/1.1` Keep-Alive 复用 TCP 连接 |
| **私有内存占用（Private）** | 24.9 MB | **21.9 MB** | 精简常驻导入模块 + 核心值对象改用 `__slots__` |

### 相比原启动器（`RelayGate`）改了什么

| 对比项 | 原启动器实现（`RelayGate.ServerQueryService`） | rxsend整合器 实现 |
| --- | --- | --- |
| **服务器地址管理** | 9 台服务器硬编码在 `ServerCatalog` 中 | 支持任意地址运行时增删，自动同步 `server_catalog.php` |
| **A2S Challenge 握手** | 每轮重试均重新发起握手 | 同会话缓存 Challenge 30 秒，大幅减少往返包 |
| **Source 分包重组** | 仅支持 10/12 字节头的未压缩分包，遇压缩包直接抛异常 | 锚点探测包头长度（兼容 4 种包头布局）+ 完整支持 `bzip2` 解压 |
| **采样与重试策略** | 固定跑满 N 次循环，成功后也不提前退出 | 采样次数可配，成功即止，失败短重试不重复解析同一包 |
| **C 字符串解码** | 逐字节塞入 `List<byte>` 再 `ToArray` | 直接在 `memoryview` / `buffer` 上定位 `\0` 切片解码 |
| **线程与 UI 模型** | WinForms `Timer` + `ThreadPool` 回调阻塞 UI 线程 | 后台线程池并发采样 + 本地 HTTP 快照缓存，前端读取零阻塞 |
| **`A2S_RULES` 查询** | 每次刷新全表时无条件附带查询（每台服多 2 个 RTT） | 列表刷新只查 `INFO`，仅在点开服务器详情时按需查 `RULES` |
| **回合数据轮询** | 固定 2 秒轮询，忽略服务端限流 | 默认 10 秒轮询，严格遵守 `retry_after` 退避，前端本地按秒走秒 |
| **启动前进程判定** | 单次点击触发约 9 次全系统进程枚举 | 后台单次 Toolhelp 快照 + PID 缓存快路径 |
| **自动挤服机制** | 5 秒探测窗口 + 单次采样，读到空位立刻拉起 | **0.5 秒探测**，刚从满员降下来时直接请求连接。识别到满员或超时可继续排队 |

---

## 默认公开服务器（13 台）

桌面端初次启动和网页版构建使用同一份[公开清单](neoprobe/public_servers.py)，并从社区目录补充新增公开服。当前人数和战局事件请在[在线面板](https://s0yor1n.cv/)查看。

| 服务器 | 连接地址 |
| --- | --- |
| mio服① | `43.249.193.77:27076` |
| mio服② | `43.249.193.77:27265` |
| mio服③ | `43.249.193.77:27852` |
| mio服④ | `202.189.23.252:27045` |
| mio服⑤ | `202.189.23.252:27235` |
| mio服⑥ | `202.189.23.252:27265` |
| 娘娘测试服 | `202.189.21.228:27076` |
| 白菜测试服 | `202.189.21.228:27265` |
| 猫娘窝测试服 | `202.189.21.228:27852` |
| ①服（附属） | `202.189.10.95:27045` |
| 娘娘测试服（附属） | `202.189.10.95:27265` |
| 大肥鱼测试服 | `202.189.10.95:27852` |
| 兑换服 | `202.189.21.228:31284` |

如需扫描相关主机网段确认是否有新增端口实例（仅发送标准 `A2S_INFO` 请求）：

```bash
python tools/scan_ports.py 43.249.193.77 202.189.23.252 202.189.21.228
python tools/scan_ports.py --ports 27000-27900,31000-32000 --timeout 1.6 202.189.21.228
```

> 满载服务器在高峰期约有 20% 的单次 UDP A2S 丢包率，因此 rxsend整合器 默认启用 `--retries 3` 短重试保障列表稳定。

---

## GitHub Pages 在线网页版部署与预览

仓库内置了完整的静态网页版（[`docs/index.html`](docs/index.html)、[`docs/goc.html`](docs/goc.html)）与定时采集部署工作流（[`.github/workflows/pages.yml`](.github/workflows/pages.yml)）：

1. **云端定时采集**。Cloudflare 每 5 分钟检查一次。站点快照满 12 分钟或无法读取时，Worker 请求 GitHub Actions 构建并部署 Pages。触发成功后进入 10 分钟冷却期，期间只记录心跳。GitHub 另在每小时第 23 分钟安排一次兜底运行，实际执行时间可能延后。构建时会把服务器摘要直接写入页面，玩家名单和规则从 `data/state.json` 加载。浏览器约每 10 秒读取回合接口，独立更新倒计时、回合模式和战局事件。
2. **Fork 后开启 Pages 步骤**：
   - 将仓库推送到你的 GitHub 账号下（`main` 分支）。
   - 打开仓库 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
   - 进入 **Actions → Deploy NeoProbe Pages** 手动点击一次 **Run workflow**（或等待定时任务触发），部署完成后即可通过 `https://<你的用户名>.github.io/<仓库名>/` 访问。
3. **本地构建与预览网页版**：
   ```bash
   python tools/build_pages.py --out _site
   python -m http.server 8800 --bind 127.0.0.1 --directory _site
   ```
4. **配置定时采集**。为 [Worker](tools/population/worker.mjs) 创建仅限目标仓库的 GitHub 细粒度令牌，只授予 Actions 读写和默认的 Metadata 只读权限。通过 Wrangler 隐藏提示输入令牌，避免在命令行、配置文件或代码中写入明文。不要复用 GitHub CLI 登录凭据。
   ```bash
   cd tools/population
   npx wrangler secret put PAGES_DISPATCH_TOKEN
   npx wrangler deploy
   curl https://players.s0yor1n.cv/v1/cron
   ```
   `configured` 表示已配置符合格式的密钥。请在 [Actions](https://github.com/huyuchengnb-rgb/neoprobe/actions/workflows/pages.yml) 核对对应的 `workflow_dispatch` 是否成功。密钥缺失时仅停用 Worker 触发构建的功能，按需人数查询和 GitHub 兜底计划仍可运行。到期前请更新密钥。


---

## 导出与打包分发（`v1.19.1`）

```bash
python tools/release.py            # 一键产出全套成品：exe + pyz + 使用说明 + zip
python tools/release.py --pyz-only # 未安装 PyInstaller 的环境下仅生成 .pyz
```

构建产物保存在 `dist/` 目录，文件名一律用中文 `rxsend整合器`。GitHub 会在上传时去掉 Release 资产名里的中文（平台限制），所以下载页显示成 `rxsend.exe`、`rxsend.pyz`、`rxsend-1.19.1-win64.zip`；它们和 `rxsend整合器.exe`、`rxsend整合器.pyz`、`rxsend整合器-1.19.1-win64.zip` 是同一份文件，下载后重命名即可，压缩包内始终是中文名。

| 产物文件 | `v1.19.1` 体积 | 说明 |
| --- | --- | --- |
| `rxsend整合器.exe` | **20.0 MiB** | Windows 64 位免安装单文件桌面程序，**无需安装 Python**，双击直接打开原生 WebView2 窗口 |
| `rxsend整合器-1.19.1-win64.zip` | **23.0 MiB** | 完整发行压缩包：含 `rxsend整合器.exe`、`使用说明.txt`、备用 `rxsend整合器.pyz` 及技术说明 |
| `rxsend整合器.pyz` | **3.1 MiB** | 纯 Python 标准库跨平台单文件归档（需本机已安装 Python 3.10+） |

- **体积构成说明**：`v1.19.1` 将原生 WebView2 桌面壳、**GOC 四关训练（含离线背景音乐 `goc-yuai.mp3`）** 与在线工具的入口打包进了离线资源中（静态资源通过 `sys._MEIPASS` / `pkgutil.get_data` 读取，本地 HTTP 服务支持 `Range` 分片音频流）；因此相比早期纯文本面板，`rxsend整合器.pyz` 为 3.1 MiB，而内嵌了 CPython 运行时的单文件 `rxsend整合器.exe` 为 20.0 MiB。若仅需打包不含额外发行附件的 `.pyz`，也可直接运行 `python tools/pack.py`。
- **双击与命令行兼容**：
  - 直接双击 `rxsend整合器.exe`（无参数）默认等同于 `--desktop`，启动原生 WebView2 桌面窗口。
  - 若在老旧 Win10 上未安装 WebView2 运行时，可根据弹窗引导安装微软官方运行时，或使用 `rxsend整合器.exe --serve` 切换为浏览器模式（配合环境变量 `NEOPROBE_NO_BROWSER=1` 可静默启动后台服务）。
  - 所有 CLI 参数对 `rxsend整合器.exe` 与 `rxsend整合器.pyz` 均可用（例如 `rxsend整合器.exe --vip` 或 `python rxsend整合器.pyz --help`）。
- **Windows SmartScreen 提示**：由于未购买商业代码签名证书，首次在 Windows 上运行 `rxsend整合器.exe` 时若遇到「Windows 已保护你的电脑」拦截，点击「**更多信息 → 仍要运行**」即可。可执行文件已内嵌完整的版本属性与多尺寸高清图标（16–256 像素，十种尺寸）。

---

## 自动化测试（107 个 Python 测试和 5 个网页估算测试）

协议解析与业务状态机拥有完整的离线单元测试套件，通过 `tests/mock_server.py` 在本地模拟真实 Source 服务器（涵盖强制 Challenge 握手、3 包分包、4 种包头布局、`bzip2` 压缩分包及 EDF 扩展字段）：

```bash
python -m unittest discover -s tests -v
node --test tests/test_web_latency.cjs tests/test_round_events.cjs
```

- **测试覆盖范围**：地址解析（IPv4 / 域名 / IPv6 / `steam://`）、Challenge 握手、分包重组、压缩分包、玩家列表、服务器规则、超时与端口关闭、Gamemode 推断、回合解析与时间差补偿、限流退避、服务器目录同步、本机客户端探针读取、换图与空位节奏观测、启动命令构造、GMod 路径归一化（根目录 / `gmod.exe` / `bin\win64`）、挤服状态机、VIP 字段兼容与日期解析、GitHub Pages 静态快照构建及本机桥接 CORS 校验。
- **本地模拟回合接口测试**：
  ```bash
  python tests/mock_rounds_api.py 8799
  python -m neoprobe --serve --rounds-api http://127.0.0.1:8799/status.php
  ```
- **前端调试技巧**：面板 URL 支持 `#open=1.2.3.4:27015` 自动展开指定服务器详情；附加 `?probe=1` 会将渲染状态实时写入页面标题；附加 `?vip=1` 可直接展开 VIP 身份详情弹窗。

---

## 目录结构

```text
neoprobe/
  __init__.py         包入口与版本号定义（v1.19.1）
  __main__.py         CLI 命令行入口
  a2s.py              Source A2S 协议实现（INFO / PLAYER / RULES、分包重组、Challenge 缓存）
  rounds.py           回合接口与目录客户端（status.php / server_catalog.php、时间差补偿、限流退避）
  clientstate.py      本机客户端探针读取（neoprobe_rounds.json 打分挑选）
  slots.py            空位与换图节奏观测（按玩家名单对比统计）
  launch.py           游戏定位与启动（注册表 / libraryfolders.vdf / 进程快照与 PID 快路径）
  queue.py            满员监视、连接与重试
  connection.py       识别游戏连接反馈，只读本次请求后的新增日志
  vip.py              身份查询（本机 SteamID64 定位 / identity.php / 到期字段自适应与本地登记）
  public_servers.py   桌面初始清单与网页公开服务器列表
  manager.py          清单持久化 + 后台并发查询 + 回合轮询 + 游戏状态缓存
  server.py           本地 HTTP/1.1 服务 + JSON API（含 /api/pulse）+ 静态资源（含 Range 音频流支持）
  desktop.py          原生 WebView2 桌面窗口壳（单实例互斥 / 窗口位置记忆 / 支持下载与外链打开）
  web/
    index.html        桌面与本地 Web 统一面板（服务器监控 + GOC 与 O4 + RX 美化资源站 + RX Wiki + MIO 服规）
    goc.html          内置 GOC 奇术终端 · 训练模式页面（4 关训练与考试计时）
    favicon.png       面板图标
    assets/
      goc-yuai.mp3    内置 GOC 训练默认离线背景音乐（雨爱）
tools/
  entry.py            PyInstaller exe 启动入口（双击无参数默认进入 --desktop 原生桌面窗口）
  release.py          一键构建发行版（rxsend整合器.exe + rxsend整合器.pyz + 使用说明.txt + win64.zip）
  population/worker.mjs  独立人数查询服务（rxsend-players）
  build_pages.py      构建 GitHub Pages 静态站点与并发采集 A2S 快照（data/state.json）
  pack.py             打包纯标准库单文件 dist/rxsend整合器.pyz
  make_icon.py        生成多尺寸应用图标（assets/rxsend.ico）
  version_info.txt    Windows exe 版本属性描述文件
  scan_ports.py       UDP 端口扫描工具（排查同主机其他 Source 实例）
  orig_rounds_probe.py                  对照原启动器 status.php 解析结果
  roundwatch.py / groundtruth.py / gt_analyze.py  回合边界观测与校验脚本
  gmod/               可选 GMod 客户端探针与服务端回合上报 Lua 插件（neoprobe_reporter.lua）
  server/             配套 PHP 回合数据接收端（rounds.php）
docs/
  index.html          GitHub Pages 在线网页版主面板（直连 status.php + 独立人数服务 + A2S 快照 + 本机桥接）
  goc.html            GitHub Pages 在线版 GOC 奇术终端页面
  favicon.png         站点图标
  assets/
    web-latency.js    浏览器延迟估算与异常样本处理
    local-latency.js  可选的桌面端延迟读取
    goc-yuai.mp3      在线版默认背景音乐（雨爱）
  data/
    state.json        初始 A2S 快照（Actions 部署时自动生成最新 _site/data/state.json）
.github/workflows/
  pages.yml           生成 A2S 快照并部署 Pages，每小时第 23 分钟安排兜底运行
assets/
  rxsend.svg         RX 图标源文件（安装 resvg-py 后运行 python tools/make_icon.py 重新生成各尺寸）
  rxsend.ico        Windows 应用图标（含 16–256 像素，十种尺寸）
  rxsend.png        高清 PNG 图标
  web-preview.png     GitHub 首页的网页版预览
dist/                 打包导出产物目录（rxsend整合器.exe / rxsend整合器-1.19.1-win64.zip / rxsend整合器.pyz）
tests/
  mock_server.py      本地模拟 Source 服务器（Challenge / 分包 / bzip2 压缩）
  mock_rounds_api.py  本地模拟 status.php 回合接口
  test_a2s.py          14 个用例
  test_catalog.py       7 个用例
  test_clientstate.py  10 个用例
  test_mapinfo.py       4 个用例
  test_pages.py         5 个用例
  test_rounds_launch.py 20 个用例
  test_queue.py         9 个用例
  test_slots.py         8 个用例
  test_vip.py          16 个用例
```

---

## 致谢与说明

- **协议与设计参考**：A2S 探测、游戏拉起与回合接口对齐自原启动器 `RelayGate.ServerQueryService`、`LaunchService` 与 `ServerRoundsApiClient`，在此基础上使用纯 Python 标准库重写并修复了分包解压、限流退避与假空位抢位等痛点。
- **GOC 奇术终端（训练模式）**：整合自 [bairen048-design/RXSEND](https://bairen048-design.github.io/RXSEND/)（原作者：B 站 **小小白仁ovo**），内置于桌面版与在线网页版顶栏，支持挂机挤服期间同屏练习。
- **RX 美化资源站**：数据直连 [rx.l1ght.xyz](https://rx.l1ght.xyz/)（**Powered by L1gHT**，基于 OpenList 接口），支持目录浏览、搜索、直链复制与原站视图切换。
- **安全与隐私边界**：
  - 所有服务器探测均为只读标准 Valve A2S 查询，查询频率与手动打开 Steam 服务器浏览器相当；「启动游戏 / 进服」仅在用户主动点击或传入 `--launch` / `--queue` 时触发本地 Steam / GMod。
  - 本地桌面版与 `--serve` 默认只监听 `127.0.0.1` 回环地址，不对外网暴露；若自行修改 `--host` 对外共享，请注意 UDP 探测将使用运行机器的出口 IP。

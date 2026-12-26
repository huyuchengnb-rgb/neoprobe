"""一条命令产出可交付的成品：dist/rxsend整合器.exe + dist/rxsend整合器-<版本>-win64.zip

    python tools/release.py            # 打包 exe + 说明 + zip
    python tools/release.py --pyz-only # 只出 .pyz（不装 PyInstaller 的环境）

exe 需要 PyInstaller（`pip install pyinstaller`）；缺了会自动跳过 exe，只出 .pyz，
不会让整个导出失败。默认使用 assets/rxsend.ico，重建图标需要 resvg-py。
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
BUILD = ROOT / "build"
ASSETS = ROOT / "assets"
ICON = ASSETS / "rxsend.ico"

HELP_TEXT = """\
rxsend整合器 —— 服务器监控面板
==========================

【怎么看】
  双击 rxsend整合器.exe，直接弹出一个窗口。
  没有黑色命令行窗口，也不用打开浏览器 —— 它自己就是一个桌面程序。

【怎么关】
  关窗口就是退出，后台不留进程。
  重复双击不会开出第二个窗口，而是把已经开着的那个叫到前面来。

【能做什么】
  · 网页版默认估算延迟。要查看本机实测值，打开桌面版并在「本机桥接」选择「桌面实测」。
  · 一览所有服务器的人数 / 延迟 / 地图 / 在线状态（默认 15 秒刷新）
  · 战局事件：悬停查看图标名称，点击服务器行展开大图和中文名称。
  · 剩余回合 / 倒计时：按「还剩几局」挑服，提前安排
  · 一键进服：点「进服」直接启动 Garry's Mod 连上指定服务器
  · 专属加分：点「启动原版」，在 Neobreach 确认登录并保持运行。加分以服内结算为准。
  · 预启动游戏：本次启用控制台日志，日志保存在本机，可能包含聊天内容。
    游戏已打开时可点「复制日志命令」，在游戏控制台执行。
  · 自动挤服：进入主菜单后点「挤服」。每半秒探测，满员转为空位时立即请求连接。
    明确收到目标服满员或超时反馈才会重试，最多共 4 次。无反馈时可手动继续。
  · GOC 奇术终端：内置 4 关训练与考试计时，新增 O4 在线练习，切换页面不会中断挤服
  · MIO 服规：在线阅读原始协作文档，更新由金山文档同步。可关闭协作邀请后阅读，断网可查看美化包提示
  · RX Wiki：顶栏在线查看 MIO 服档案库，支持阵营、5K、事件和物品等快捷入口
  · RX 美化资源站：默认本站资源库（作品详情与下载），可切换社区美化包目录（rx.l1ght.xyz）浏览、全站搜索与原站视图
  · 查看身份：右上角标签显示是否 VIP（有到期数据时显示剩余天数）

【数据存在哪】
  %LOCALAPPDATA%\\NeoProbe\\
    servers.json   监控清单
    window.json    窗口大小与位置（下次打开还原）
    webview\\       界面偏好（排序、筛选等）
    desktop.log    出问题时的日志，反馈问题请带上它
  删掉整个目录 = 恢复初始设置。

【常见问题】
  · Windows 提示"已保护你的电脑" → 点「更多信息」→「仍要运行」。
    程序没有购买代码签名证书，首次运行都会这样提示。
  · 弹窗提示缺少 WebView2 运行时（老 Win10 才会）→ 装一次即可，微软官方：
        https://go.microsoft.com/fwlink/p/?LinkId=2124703
    装不了的话可以改用浏览器模式（会自动打开浏览器）：
        rxsend整合器.exe --serve
  · 想指定 Garry's Mod 路径：
        rxsend整合器.exe --desktop --gmod "D:\\SteamLibrary\\steamapps\\common\\GarrysMod"
  · 没装 Steam / 装在别的盘也能用，只是「进服」会提示找不到游戏。
  · 命令行功能（--vip / --queue / --json / 单次查询）在
    「备用-py版本」里：python rxsend整合器.pyz --help

【回合倒计时是怎么来的（重要）】
  数据来自社区接口 status.php（和原启动器同一个地址、同一套字段），
  面板每 10 秒拉一次，界面上由本地时钟走秒，不再重复请求。

  覆盖范围取决于服务端有没有上报：
    · 已上报的服 → 显示「剩 N 局」+ 倒计时 + 阶段（回合中/准备阶段/回合结束…）
    · 接口收录但当前没在打 → 显示「空闲 · 无对局」（兑换服这类地图不打回合）
    · n!n 服未进接口，但把「剩余 / 回合」写进了服务器名 → 面板解析名称显示
      倒计时和「剩 N 局」，并标注「名称」（数据由服端插件写入，随人数刷新）
    · 以上都没有 → 如实显示「未上报」，不会用配置值冒充倒计时

  服务器列表同时从 server_catalog.php 在线更新（新版启动器同款机制），
  社区加了新服，面板重启后会自动并进来，不用手动录地址。

【其余情况怎么办】
  · 开着代理 / VPN 时回合和战局事件不显示？
    回合接口在境内，系统代理会把它绕到境外导致连接被关闭。本程序已对
    社区接口显式直连，不受系统代理影响；网页版请在代理软件里把
    neomio.nigigasaki.live 设为直连（DIRECT）。
  · 你正在玩的那台服，客户端探针会给出实测回合（列表标「本机」）
  · 没在接口里的服，可以看「空位节奏」（多久空一次位）和「本图已持续」，
    这两个都是实测值，对挑服/挤服同样有用
  · 想让某台服也有回合数，只能由那台服自己上报（见下方套件）

【想让接口没收录的服也有回合数？】
  随包附带了服务端插件与接收端，服主装一次即可：
    tools/gmod/neoprobe_reporter.lua   服务端插件（放到 addons/，改一行接收地址）
    tools/server/rounds.php            接收端（丢到任意 PHP 站点）
  装好后把面板的「回合接口」改成 rounds.php 的地址就行，不用改代码。
"""


def run(cmd: list[str]) -> int:
    print("$ " + " ".join(cmd))
    return subprocess.call(cmd, cwd=str(ROOT))


def build_icon() -> None:
    if ICON.exists():
        return
    subprocess.check_call([sys.executable, str(ROOT / "tools" / "make_icon.py")])


def build_pyz() -> Path | None:
    out = DIST / "rxsend整合器.pyz"
    if run([sys.executable, str(ROOT / "tools" / "pack.py")]) != 0 or not out.exists():
        return None
    return out


def build_exe() -> Path | None:
    try:
        import PyInstaller  # noqa: F401
    except ImportError:
        print("! 未安装 PyInstaller，跳过 exe（pip install pyinstaller 后可出单文件 exe）")
        return None

    # --windowed：双击不弹黑窗口、全程没有控制台。
    # 界面在 WebView2 里渲染，所以要把 pywebview 连同它自带的 WebView2 组件一起收进去。
    cmd = [
        sys.executable, "-m", "PyInstaller", "--noconfirm", "--onefile", "--windowed",
        "--name", "rxsend整合器",
        "--distpath", str(DIST), "--workpath", str(BUILD), "--specpath", str(BUILD),
        "--paths", str(ROOT),
        "--add-data", f"{ROOT / 'neoprobe' / 'web'};neoprobe/web",
        "--collect-all", "webview",
        "--hidden-import", "webview.platforms.winforms",
        "--hidden-import", "clr",
        "--version-file", str(ROOT / "tools" / "version_info.txt"),
        str(ROOT / "tools" / "entry.py"),
    ]
    if ICON.exists():
        cmd[-1:-1] = ["--icon", str(ICON)]
    exe = DIST / "rxsend整合器.exe"
    if run(cmd) != 0:
        raise RuntimeError("打包失败，已停止导出以免混入旧版程序。")
    return exe if exe.exists() else None


def make_zip(exe: Path | None, pyz: Path | None) -> Path | None:
    version = "1.0.0"
    try:
        sys.path.insert(0, str(ROOT))
        from neoprobe import __version__ as version  # type: ignore
    except Exception:
        pass

    target = DIST / f"rxsend整合器-{version}-win64.zip"
    if target.exists():
        target.unlink()

    help_path = DIST / "使用说明.txt"
    help_path.write_text(HELP_TEXT, encoding="utf-8-sig")   # 带 BOM，记事本不乱码

    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        if exe and exe.exists():
            zf.write(exe, "rxsend整合器.exe")
        if pyz:
            zf.write(pyz, "备用-py版本/rxsend整合器.pyz")
            # 这份 cmd 是给"只有 Python、拿不到 exe"的人用的，直接跑同目录的 pyz
            cmd_text = (
                "@echo off\r\n"
                "chcp 65001 >nul\r\n"
                'cd /d "%~dp0"\r\n'
                "echo 正在启动 rxsend整合器 ...\r\n"
                "python rxsend整合器.pyz --desktop\r\n"
                "if errorlevel 1 (\r\n"
                "  echo.\r\n"
                "  echo 启动失败：需要 Python 3.10+ 并已加入 PATH。\r\n"
                "  echo 也可以直接双击上一层的 rxsend整合器.exe（窗口版，不需要 Python）。\r\n"
                "  pause\r\n"
                ")\r\n"
            )
            zf.writestr("备用-py版本/启动（需Python）.cmd", cmd_text.encode("utf-8-sig"))
        zf.write(help_path, "使用说明.txt")
        # 回合上报套件：服主装一次，九台服就有真实回合数（客户端拿不到别人那台服的状态）
        for src, arc in (
            (ROOT / "tools" / "gmod" / "neoprobe_reporter.lua",
             "回合上报套件/服务端插件/neoprobe_reporter.lua"),
            (ROOT / "tools" / "server" / "rounds.php",
             "回合上报套件/接收端/rounds.php"),
            (ROOT / "tools" / "gmod" / "neoprobe_rounds.lua",
             "回合上报套件/客户端探针（可选）/neoprobe_rounds.lua"),
        ):
            if src.exists():
                zf.write(src, arc)
        zf.write(ROOT / "README.md", "技术说明.md")
    return target


def human(n: int) -> str:
    return f"{n / 1024 / 1024:.1f} MB" if n > 1024 * 1024 else f"{n / 1024:.0f} KB"


def main() -> int:
    ap = argparse.ArgumentParser(description="导出可交付的成品")
    ap.add_argument("--pyz-only", action="store_true", help="只打 .pyz，不尝试 exe")
    args = ap.parse_args()

    DIST.mkdir(exist_ok=True)
    build_icon()

    exe = None if args.pyz_only else build_exe()
    pyz = build_pyz()
    target = make_zip(exe, pyz)

    print("\n===== 导出结果 =====")
    for item in (exe, pyz, target):
        if item and item.exists():
            print(f"  {item.relative_to(ROOT)}  {human(item.stat().st_size)}")
    if target:
        print(f"\n分发这个文件即可：{target}")
    return 0 if target else 1


if __name__ == "__main__":
    raise SystemExit(main())

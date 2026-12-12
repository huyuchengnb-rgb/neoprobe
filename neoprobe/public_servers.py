"""桌面只读测速与 Pages 构建共用的公开服务器清单。"""

# Default public server list; server_catalog.php entries are merged automatically.
PUBLIC_SERVERS: list[dict[str, str]] = [
    {"address": "43.249.193.77:27076", "label": "mio服①"},
    {"address": "43.249.193.77:27265", "label": "mio服②"},
    {"address": "43.249.193.77:27852", "label": "mio服③"},
    {"address": "202.189.23.252:27045", "label": "mio服④"},
    {"address": "202.189.23.252:27235", "label": "mio服⑤"},
    {"address": "202.189.23.252:27265", "label": "mio服⑥"},
    {"address": "202.189.21.228:27076", "label": "娘娘测试服"},
    {"address": "202.189.21.228:27265", "label": "白菜测试服"},
    {"address": "202.189.21.228:27852", "label": "猫娘窝测试服"},
    {"address": "202.189.10.95:27045", "label": "①服（附属）"},
    {"address": "202.189.10.95:27265", "label": "娘娘测试服（附属）"},
    {"address": "202.189.10.95:27852", "label": "大肥鱼测试服"},
    {"address": "202.189.21.228:31284", "label": "兑换服"},
]

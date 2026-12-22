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
    # n!n 服：社区 catalog 里有，但 Actions 构建时拉 catalog 经常超时，写进基础清单免得漏掉
    {"address": "43.249.195.159:30303", "label": "n!n 正式服 #1"},
    {"address": "43.249.195.159:50304", "label": "n!n 正式服 #2"},
    {"address": "202.189.10.44:20202", "label": "n!n 正式服 #3"},
    {"address": "202.189.10.44:10101", "label": "n!n 奶龙测试服"},
]

"""网页端两个清单必须一致：state.json 的服列表（PUBLIC_SERVERS）与实时人数 Worker 的地址表。

不一致时，新加的服会只出现在表格里却永远没有实时人数（或者反过来）。
"""

import pathlib
import re
import unittest

from neoprobe.public_servers import PUBLIC_SERVERS

ROOT = pathlib.Path(__file__).resolve().parent.parent
NIN = [
    "43.249.195.159:30303",
    "43.249.195.159:50304",
    "202.189.10.44:20202",
    "202.189.10.44:10101",
]


def worker_addresses() -> list[str]:
    js = (ROOT / "tools" / "population" / "worker.mjs").read_text(encoding="utf-8")
    block = re.search(r"export const addresses = \[(.*?)\];", js, re.S)
    assert block, "worker.mjs 里找不到 addresses"
    return re.findall(r'"([0-9.]+:\d+)"', block.group(1))


class ServerListTest(unittest.TestCase):
    def test_worker_matches_public_servers(self):
        self.assertEqual(set(worker_addresses()), {s["address"] for s in PUBLIC_SERVERS})

    def test_no_duplicates(self):
        addrs = [s["address"] for s in PUBLIC_SERVERS]
        self.assertEqual(len(addrs), len(set(addrs)))

    def test_nin_servers_present_in_both(self):
        public = {s["address"] for s in PUBLIC_SERVERS}
        for addr in NIN:
            self.assertIn(addr, public)
            self.assertIn(addr, set(worker_addresses()))

    def test_labels_non_empty(self):
        for s in PUBLIC_SERVERS:
            self.assertTrue(s["label"].strip(), s["address"])


if __name__ == "__main__":
    unittest.main()

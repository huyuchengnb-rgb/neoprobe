import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir, readFile } from 'node:fs/promises';
import { preview, localSite, localAdmin, localApi } from './preview.mjs';
const out = '../../build/mods-check';
test('Chrome: upload and resume, publish, browse, download, independent failures and OpenList fallback', async () => {
  const instance = await preview();
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  const errors = [];
  const p = await browser.newPage({ viewport: { width: 1350, height: 900 } });
  p.setDefaultTimeout(7000);
  p.on('pageerror', (err) => errors.push(err.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Content Security Policy')) errors.push(m.text());
  });
  p.on('dialog', (d) => d.accept());
  const seen = [];
  let fail = true,
    offline = false,
    oldOffline = false;
  const wait = (text) => p.getByText(text, { exact: false }).first().waitFor();
  const click = (sel) => p.locator(sel).first().click();
  const shot = (name) => p.screenshot({ path: out + '/' + name + '.png' });
  const fit = async () =>
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  try {
    await mkdir(out, { recursive: true });
    await p.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === localAdmin) {
        if (url.pathname.includes('/parts/')) {
          seen.push(url.pathname.split('/').pop());
          if (fail && seen.at(-1) === '2') {
            fail = false;
            return route.abort();
          }
        }
        return route.continue();
      }
      if (url.origin === localSite) return route.continue();
      if (url.origin === localApi) return offline ? route.abort() : route.continue();
      if (url.origin === 'https://rx.l1ght.xyz') {
        if (oldOffline) return route.abort();
        const b = req.postDataJSON() || {};
        const folder = { name: '人物', is_dir: true },
          file = { name: '资源.zip', size: 12345 };
        const data = url.pathname.includes('settings')
          ? { announcement: '公告正常' }
          : url.pathname.endsWith('/get')
            ? { raw_url: 'https://rx.l1ght.xyz/d/demo.zip' }
            : url.pathname.endsWith('search')
              ? { content: [{ ...file, parent: '/人物' }], total: 1 }
              : b.path === '/' && b.page === 1
                ? { content: [folder, file], total: 3, readme: '目录正常' }
                : { content: [{ ...file, name: '下一项.zip' }], total: 1 };
        return route.fulfill({
          headers: {
            'Access-Control-Allow-Origin': localSite,
            'Access-Control-Allow-Headers': 'content-type',
          },
          json: { code: 200, data },
        });
      }
      return route.abort();
    });
    await p.goto(localAdmin);
    await wait('暂无匹配的作品');
    for (const [name, value] of Object.entries({
      title: '信浓 · 战术外观',
      slug: 'test',
      category: '角色外观',
      summary: '九尾狐教官替换包',
      tags: '信浓，战术',
      description: '适用于 Garry’s Mod 的角色外观替换。',
      notes: '<svg onload=alert(1)>',
      install: '解压到 addons 目录',
    }))
      await p.fill('[name="' + name + '"]', value);
    await click('#editor button');
    await wait('已保存草稿');
    const buf = Buffer.alloc(8 * 1024 * 1024 + 1024, 42);
    buf.write('PK\x03\x04');
    const file = { name: '信浓.zip', mimeType: 'application/zip', buffer: buf };
    await p.setInputFiles('#files', file);
    await p.fill('.job input', '1.0');
    await p.fill('.job textarea', '首个版本');
    await click('.job button');
    await wait('重试未完成部分');
    await p.reload();
    await click('#items button');
    await p.setInputFiles('#files', file);
    await click('.job button');
    await wait('服务端确认');
    assert.deepEqual(seen, ['1', '2', '2']);
    await wait('首个版本');
    await p.evaluate(async () => {
      const dt = new DataTransfer();

      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 340;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#253342';
      ctx.fillRect(0, 0, 600, 340);
      ctx.fillStyle = '#ffdc32';
      ctx.font = 'bold 62px sans-serif';
      ctx.fillText('RX // TAC', 50, 190);
      const png = await new Promise((resolve) => canvas.toBlob(resolve));
      dt.items.add(new File([png], 'cover.png', { type: 'image/png' }));
      document.querySelector('#drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt }));
    });
    await p.locator('.job').last().locator('button').first().click();
    await wait('封面已保存');
    await p.locator('#cover').waitFor();
    await click('#preview');
    await p.locator('#previewBox').waitFor();
    await p.keyboard.press('Escape');
    assert.equal((await (await fetch(localApi + '/v1/public/mods')).json()).total, 0);
    await click('#publish');
    await wait('操作成功');
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot('admin');
    await p.setViewportSize({ width: 375, height: 810 });
    await fit();
    await p.setViewportSize({ width: 1350, height: 900 });
    let calls = 0;
    p.on('request', (req) => {
      if (req.url().startsWith(localApi)) calls++;
    });
    await p.goto(localSite + '/#rx');
    await wait('详情与下载');
    assert.equal(await p.locator('#mods-personal').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.locator('#mods-directory').isVisible(), false);
    assert.ok(calls > 0);
    await click('#mods-original');
    await wait('公告正常');
    await wait('目录正常');
    await click('#btn-rx-more');
    await wait('下一项.zip');
    await click('[data-rx-open]');
    await wait('下一项.zip');
    await click('[data-rx-path="/"]');
    await wait('人物');
    await p.keyboard.press('/');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'rx-search');
    await p.fill('#rx-search', '资源.zip');
    assert.equal(await p.locator('#rx-tbody tr').count(), 1);
    await p.press('#rx-search', 'Enter');
    await wait('全站搜索：资源.zip');
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text) => (window.testCopy = text) },
      }),
    );
    await click('[data-rx-copy]');
    await p.waitForFunction(() => window.testCopy);
    assert.equal(await p.evaluate(() => window.testCopy), 'https://rx.l1ght.xyz/d/demo.zip');
    await p.evaluate(() => {
      const old = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        window.testDownload = this.href;
        HTMLAnchorElement.prototype.click = old;
      };
    });
    await click('[data-rx-dl]');
    await p.waitForFunction(() => window.testDownload);
    assert.equal(await p.evaluate(() => window.testDownload), 'https://rx.l1ght.xyz/d/demo.zip');
    await click('#btn-rx-mode');
    await p.locator('#rx-frame').waitFor();
    assert.equal(await p.locator('#rx-frame').getAttribute('src'), 'https://rx.l1ght.xyz/');
    await click('#mods-personal');
    await wait('详情与下载');
    await p.keyboard.press('/');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'mods-search');
    await p.fill('#mods-search', '没有');
    await p.press('#mods-search', 'Enter');
    await wait('没有匹配的作品');
    await p.fill('#mods-search', '战术');
    await p.press('#mods-search', 'Enter');
    await wait('详情与下载');
    await p.selectOption('#mods-category', '角色外观');
    await wait('详情与下载');
    await p.selectOption('#mods-sort', 'downloads');
    await wait('详情与下载');
    await p.waitForFunction(() => document.querySelector('#mods-list img')?.naturalWidth);
    await p.locator('.ef-toast').waitFor({ state: 'detached' });
    await p.mouse.move(1, 1);
    await shot('list');
    await click('[data-mods-slug]');
    await wait('首个版本');
    assert.equal(await p.locator('#mods-detail svg').count(), 0);
    const download = p.waitForEvent('download');
    await click('[data-mods-download]');
    const result = await download;
    assert.deepEqual(await readFile(await result.path()), buf);
    await click('#mods-original');
    await p.locator('#rx-frame').waitFor();
    await click('#btn-rx-mode');
    assert.equal(await p.inputValue('#rx-search'), '资源.zip');
    await click('#mods-personal');
    await wait('首个版本');
    assert.equal(await p.inputValue('#mods-search'), '战术');
    await click('#btn-theme');
    await p.waitForFunction(
      () =>
        document.documentElement.dataset.theme === 'dark' &&
        !document.documentElement.classList.contains('ef-theming'),
    );
    for (const width of [768, 375, 320]) {
      await p.setViewportSize({ width, height: 835 });
      await fit();
      await p.evaluate(() => window.scrollTo(0, 0));
      if (width === 375) await shot('mobile');
    }
    await p.setViewportSize({ width: 1250, height: 900 });
    offline = true;
    await click('[data-mods-download]');
    await wait('下载暂不可用');
    await click('#mods-back');
    await p.press('#mods-search', 'Enter');
    await wait('作品暂时无法读取');
    await click('#mods-original');
    await click('#btn-rx-clear');
    await wait('人物');
    oldOffline = true;
    await click('#btn-rx-refresh');
    await wait('资源目录读取失败');
    offline = false;
    await click('#mods-personal');
    await click('#mods-retry');
    await wait('详情与下载');
    for (const tab of ['servers', 'goc', 'wiki', 'rules', 'rx']) {
      await click('#tab-' + tab);
      await p.locator('#view-' + tab).waitFor();
      assert.equal(await p.locator('#tab-' + tab).getAttribute('aria-selected'), 'true');
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(errors, p.url(), (await p.locator('body').innerText()).slice(-650));
    await shot('failure');
    throw e;
  } finally {
    await browser.close();
    await instance.close();
  }
});

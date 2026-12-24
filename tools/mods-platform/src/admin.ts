import { el, input, notice, request, run, size } from './client';
import { queue, type Config } from './queue';
type Status = 'draft' | 'published' | 'archived';
type Version = {
  version: string;
  id: string;
  size: number;
  status: Status;
  changelog: string;
  download_count: number;
  filename: string;
};
type Mod = {
  id: string;
  slug: string;
  title: string;
  category: string;
  cover: boolean;
  status: Status;
  active: string;
  pending: boolean;
  versions: Version[];
};
type List = {
  items: Mod[];
  categories: string[];
  total: number;
  limit: number;
  config: Config;
  storageReady: boolean;
};
const names = { draft: '草稿', published: '已发布', archived: '已归档' };
const form = el<HTMLFormElement>('editor'),
  versions = el<HTMLSelectElement>('versions'),
  cover = el<HTMLImageElement>('cover');
let storageReady = false;
let current: Mod | undefined,
  page = 1,
  requestId = 0,
  selection = 0;
const uploads = queue(
  () => current?.id,
  async (id) => {
    if (current?.id === id) await load(id, true);
  },
);
async function list() {
  const serial = ++requestId;
  const params = new URLSearchParams({
    q: input('search').value,
    category: input('category').value,
    status: input('status').value,
    page: String(page),
  });
  const data = await request<List>('mods?' + params);
  if (serial !== requestId) return;
  storageReady = data.storageReady;
  el('storage-note').hidden = storageReady;
  el('file-tools').hidden = !storageReady;
  if (!storageReady && !current) notice('可新建作品并保存草稿。');
  if (current) {
    input('files').disabled = !storageReady || current.status === 'archived';
    input('publish').disabled = !storageReady || !current.versions.length;
  }
  uploads.configure(data.config);
  const category = el<HTMLSelectElement>('category');
  category.replaceChildren(new Option('所有分类', ''), ...data.categories.map((x) => new Option(x, x)));
  category.value = params.get('category') || '';
  el('items').replaceChildren(
    ...data.items.map((item) => {
      const button = document.createElement('button'),
        description = document.createElement('span');
      button.textContent = item.title;
      description.textContent = item.category + ' · ' + names[item.status];
      button.append(description);
      button.dataset.id = item.id;
      button.setAttribute('aria-current', String(item.id === current?.id));
      button.onclick = run(() => load(item.id));
      return button;
    }),
  );
  if (!data.total) el('items').textContent = '暂无匹配的作品';
  el('page').textContent =
    `${page} / ${Math.max(1, Math.ceil(data.total / data.limit))} · ${data.total} 项`;
  input('prev').disabled = page === 1;
  input('next').disabled = page * data.limit >= data.total;
}
function show(mod?: Mod, keep = false) {
  current = mod;
  uploads.select(mod?.id);
  el('manage').hidden = !mod;
  el('heading').textContent = mod ? '编辑作品 · ' + names[mod.status] : '新建作品';
  if (!keep) {
    form.reset();
    for (const ctrl of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea')) {
      if (mod) ctrl.value = String(mod[ctrl.name as keyof Mod] ?? '');
      if (ctrl.name === 'slug') ctrl.readOnly = !!mod;
    }
  }
  document
    .querySelectorAll<HTMLButtonElement>('#items button')
    .forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === mod?.id)));
  if (!mod) {
    notice(storageReady ? '保存草稿后可上传封面和版本。' : '可新建作品并保存草稿。');
    return;
  }
  cover.hidden = !mod.cover;
  if (mod.cover) cover.src = '/v1/admin/mods/' + mod.id + '/cover?t=' + Date.now();
  versions.replaceChildren(
    ...mod.versions.map((v) => new Option(v.version + ' · ' + names[v.status], v.id)),
  );
  if (mod.active) versions.value = mod.active;
  input('publish').disabled = !storageReady || !mod.versions.length;
  input('unpublish').disabled =
    mod.status !== 'published' && (!mod.pending || mod.status === 'archived');
  input('archive').disabled = mod.status === 'archived' && !mod.pending;
  el('archive').textContent = mod.pending && mod.status === 'archived' ? '重试归档并撤回' : '归档';
  el('unpublish').textContent = mod.pending && mod.status === 'draft' ? '重试撤回' : '撤回作品';
  input('files').disabled = !storageReady || mod.status === 'archived';
  el('history').replaceChildren(
    ...mod.versions.map((v) => {
      const p = document.createElement('div');
      p.className = 'version';
      p.textContent = `${v.id === mod.active ? '推荐 · ' : ''}${v.version}　${names[v.status]}　${size(v.size)}　${v.download_count} 次下载\n${v.filename}\n${v.changelog}`;
      if (v.status === 'draft') {
        const edit = document.createElement('details'),
          label = document.createElement('summary');
        label.textContent = '编辑版本草稿';
        const version = document.createElement('input'),
          log = document.createElement('textarea'),
          save = document.createElement('button');
        version.setAttribute('aria-label', '版本号');
        version.value = v.version;
        version.maxLength = 48;
        log.setAttribute('aria-label', '更新日志');
        log.value = v.changelog;
        log.maxLength = 3000;
        save.textContent = '保存版本';
        save.onclick = run(async () => {
          await request('mods/' + mod.id + '/versions/' + v.id, 'PATCH', {
            version: version.value,
            changelog: log.value,
          });
          if (current?.id === mod.id) await load(mod.id, true);
          notice('版本草稿已更新');
        });
        edit.append(label, version, log, save);
        p.append(edit);
      }
      return p;
    }),
  );
  if (mod.pending) notice('GitHub 可能仍有公开附件，请重试撤回或归档。', true);
  else notice(mod.status === 'published' ? '新改动需再次发布才会公开。' : '此作品暂未公开。');
  if (!keep && innerWidth <= 760) el('heading').scrollIntoView();
}
async function load(id: string, keep = false) {
  const serial = ++selection;
  const mod = await request<Mod>('mods/' + id);
  if (serial === selection) show(mod, keep);
}
async function save() {
  const id = current?.id;
  const result = await request<{ id: string }>(
    id ? 'mods/' + id : 'mods',
    id ? 'PATCH' : 'POST',
    Object.fromEntries(new FormData(form)),
  );
  await load(result.id);
  await list();
  notice('已保存草稿，公开内容未变。');
}
form.onsubmit = (e) => {
  e.preventDefault();
  run(save)();
};
el('create').onclick = () => {
  selection++;
  show();
  form.scrollIntoView();
};
el('filters').onsubmit = (e) => {
  e.preventDefault();
  page = 1;
  run(list)();
};
el('filters').onchange = () => {
  page = 1;
  run(list)();
};
input('search').addEventListener('search', () => {
  page = 1;
  run(list)();
});
el('prev').onclick = run(async () => {
  page--;
  await list();
});
el('next').onclick = run(async () => {
  page++;
  await list();
});
for (const [action, label] of Object.entries({
  publish: '保存并发布当前资料和所选版本',
  unpublish: '撤回整个作品及全部下载',
  archive: '归档整个作品并停止下载',
})) {
  el(action).onclick = run(async () => {
    if (!current || !confirm(`确认${label}？`)) return;
    const id = current.id,
      versionId = versions.value,
      path = 'mods/' + id;
    if (action === 'publish') {
      if (!form.reportValidity()) return;
      await request(path, 'PATCH', Object.fromEntries(new FormData(form)));
    }
    try {
      await request(path + '/' + action, 'POST', { versionId });
    } catch (e) {
      if (current?.id === id) await load(id, true).catch(() => {});
      await list().catch(() => {});
      throw e;
    }
    if (current?.id !== id) return;
    await load(id);
    await list();
    notice('操作成功 · ' + names[current.status]);
  });
}
el('preview').onclick = () => {
  if (!current) return;
  const fields = Object.fromEntries(new FormData(form));
  const v = current.versions.find((x) => x.id === versions.value);
  const title = document.createElement('h2'),
    body = document.createElement('p');
  title.textContent = String(fields.title);
  body.textContent = [
    fields.category,
    fields.tags,
    fields.summary,
    fields.description,
    fields.game,
    fields.gameVersion,
    fields.compatibility,
    fields.install && '安装说明\n' + fields.install,
    fields.notes && '注意事项\n' + fields.notes,
    v && `推荐版本 ${v.version} · ${size(v.size)}\n${v.changelog}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  el('snapshot').replaceChildren(...(current.cover ? [cover.cloneNode()] : []), title, body);
  el<HTMLDialogElement>('previewBox').showModal();
};
show();
run(list)();

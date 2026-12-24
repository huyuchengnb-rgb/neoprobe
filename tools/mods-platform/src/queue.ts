import { el, input, notice, request, size } from './client';
export type Config = {
  partSize: number;
  maxSize: number;
  maxCover: number;
  formats: Record<string, string[]>;
};
type Session = {
  id: string;
  state: string;
  done: number[];
  partSize: number;
  parts: number;
  size: number;
  filename: string;
  modId: string;
  fingerprint: string;
  expires: number;
};
async function fingerprint(file: File, step: number) {
  // Bound memory to one part even for multi-GiB archives.
  const hashes = new Uint8Array(Math.ceil(file.size / step) * 32);
  for (let i = 0; i < file.size; i += step) {
    hashes.set(
      new Uint8Array(await crypto.subtle.digest('SHA-256', await file.slice(i, i + step).arrayBuffer())),
      (i / step) * 32,
    );
  }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', hashes)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}
function send(
  id: string,
  n: number,
  bytes: Blob,
  progress: (value: number) => void,
  signal: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open('PUT', `/v1/admin/uploads/${id}/parts/${n}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => progress(e.loaded);
    xhr.responseType = 'json';
    xhr.onload = () =>
      xhr.status === 200 && xhr.response?.partNumber === n
        ? resolve()
        : reject(new Error(xhr.response?.error?.message || '分片上传失败'));
    xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject(new Error('传输中断'));
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort);
    xhr.send(bytes);
  });
}
export function queue(current: () => string | undefined, refresh: (id: string) => Promise<void>) {
  let config: Config,
    tail = Promise.resolve();
  const totals = new Map<HTMLElement, { loaded: number; total: number }>();
  const files = input('files');
  const jobs = new Map<string, Set<HTMLElement>>();
  function select(id?: string) {
    el('jobs').replaceChildren(...(id ? jobs.get(id) || [] : []));
    overall();
  }
  function overall() {
    let loaded = 0,
      total = 0;
    totals.forEach((x, item) => {
      if (item.isConnected) {
        total += x.total;
        loaded += x.loaded;
      }
    });
    el<HTMLProgressElement>('overall').value = total ? loaded / total : 0;
  }
  function add(file: File) {
    const modId = current(),
      ext = file.name.split('.').pop()!.toLowerCase();
    if (!modId || files.disabled || !config) return;
    if (!Object.hasOwn(config.formats, ext)) return notice('不支持此格式：' + file.name, true);
    const mime = config.formats[ext][0],
      cover = mime.startsWith('image/');
    if (!file.size || file.size > (cover ? config.maxCover : config.maxSize))
      return notice('文件大小超出限制', true);
    const item = document.createElement('div'),
      title = document.createElement('b'),
      bar = document.createElement('progress'),
      status = document.createElement('small');
    const version = document.createElement('input'),
      log = document.createElement('textarea'),
      start = document.createElement('button'),
      cancel = document.createElement('button');
    version.placeholder = '版本号，例如 1.0.0';
    version.maxLength = 48;
    log.placeholder = '更新日志';
    log.maxLength = 3000;
    item.className = 'job';
    title.textContent = file.name;
    start.textContent = '加入上传队列';
    cancel.textContent = '取消';
    item.append(title, ...(cover ? [] : [version, log]), bar, status, start, cancel);
    if (!jobs.has(modId)) jobs.set(modId, new Set());
    jobs.get(modId)!.add(item);
    el('jobs').append(item);
    const controller = new AbortController(),
      signal = controller.signal;
    let session: Session | undefined,
      key = '',
      keyDraft = `rx-draft:${modId}:${file.name}:${file.size}`;
    version.value = localStorage.getItem(keyDraft) || '';
    log.value = localStorage.getItem(keyDraft + ':log') || '';
    let startTime = 0,
      initial = 0,
      confirmed = 0;
    function progress(loaded: number) {
      bar.max = file.size;
      bar.value = loaded;
      totals.set(item, { total: file.size, loaded });
      overall();
      const speed = ((loaded - initial) * 1000) / Math.max(1, performance.now() - startTime);
      status.textContent = `${Math.floor((loaded / file.size) * 100)}% · ${size(loaded)} / ${size(file.size)} · ${size(Math.max(0, speed))}/s`;
    }
    progress(0);
    function clear() {
      localStorage.removeItem(key);
      localStorage.removeItem(keyDraft);
      localStorage.removeItem(keyDraft + ':log');
    }
    async function upload() {
      if (signal.aborted) return;
      status.textContent = '校验文件…';
      const hash = await fingerprint(file, config.partSize);
      key = keyDraft + ':' + hash;
      const saved = localStorage.getItem(key);
      if (saved) {
        session = await request<Session>('uploads/' + saved);
        if (
          session.filename !== file.name ||
          session.size !== file.size ||
          session.fingerprint !== hash ||
          session.modId !== modId
        )
          throw new Error('文件与会话不符');
        if (session.state === 'aborted' || (session.state === 'open' && Date.now() > session.expires))
          session = undefined;
      }
      if (signal.aborted) return;
      if (!session) {
        session = await request<Session>('uploads', 'POST', {
          modId,
          filename: file.name,
          size: file.size,
          fingerprint: hash,
          mime,
          kind: cover ? 'cover' : 'package',
        });
        localStorage.setItem(key, session.id);
      }
      const s = session;
      let loaded = s.done.reduce(
        (sum, n) => sum + Math.min(s.partSize, file.size - (n - 1) * s.partSize),
        0,
      );
      initial = confirmed = loaded;
      startTime = performance.now();
      progress(loaded);
      for (let n = 1; n <= s.parts && s.state === 'open'; n++) {
        if (s.done.includes(n)) continue;
        if (signal.aborted) return;
        const bytes = file.slice((n - 1) * s.partSize, n * s.partSize);
        await send(s.id, n, bytes, (amount) => progress(loaded + amount), signal);
        loaded += bytes.size;
        confirmed = loaded;
        progress(loaded);
      }
      if (signal.aborted) return;
      cancel.disabled = true;
      if (s.state === 'open') status.textContent = '正在合并分片并核验 GitHub 附件…';
      if (s.state === 'open')
        Object.assign(s, await request('uploads/' + s.id + '/complete', 'POST', {}));
      let text = '封面已保存';
      if (!cover) {
        const result = await request<{ version: string; size: number }>(
          'mods/' + modId + '/versions',
          'POST',
          { uploadId: s.id, version: version.value.trim(), changelog: log.value },
        );
        text = '版本 ' + result.version + ' 已保存';
      }
      clear();
      progress(s.size);
      status.textContent = text + ' · 服务端确认 ' + size(s.size) + ' · 待发布';
      start.hidden = true;
      cancel.hidden = true;
      if (modId && current() === modId)
        await refresh(modId).catch(() => notice('上传完成，请刷新版本列表', true));
    }
    start.onclick = () => {
      if (!cover && !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(version.value.trim())) {
        status.textContent = '请填写有效版本号';
        return;
      }
      localStorage.setItem(keyDraft, version.value);
      localStorage.setItem(keyDraft + ':log', log.value);
      start.disabled = version.disabled = log.disabled = true;
      status.textContent = '等待上传…';
      tail = tail.then(upload).catch((e) => {
        if (signal.aborted) return;
        progress(confirmed);
        status.textContent = '失败 · ' + e.message;
        start.textContent = '重试未完成部分';
        start.disabled = version.disabled = log.disabled = cancel.disabled = false;
      });
    };
    cancel.onclick = () => {
      controller.abort();
      cancel.disabled = start.disabled = true;
      tail = tail
        .then(async () => {
          if (session) {
            const s = await request<Session>('uploads/' + session.id);
            if (s.state === 'open') await request('uploads/' + s.id + '/abort', 'POST', {});
          }
          clear();
          totals.delete(item);
          jobs.get(modId)?.delete(item);
          item.remove();
          overall();
        })
        .catch((e) => {
          status.textContent = '取消失败 · ' + e.message;
          cancel.disabled = false;
        });
    };
  }
  files.onchange = () => {
    Array.from(files.files || []).forEach(add);
    files.value = '';
  };
  el('drop').ondragover = (e) => e.preventDefault();
  el('drop').ondrop = (e) => {
    e.preventDefault();
    Array.from(e.dataTransfer?.files || []).forEach(add);
  };
  return {
    select,
    configure(c: Config) {
      config = c;
      files.accept = Object.keys(c.formats)
        .map((k) => '.' + k)
        .join(',');
      el('hint').textContent =
        `作品包 < ${size(c.maxSize)}　封面 ≤ ${size(c.maxCover)}　·　${files.accept}`;
    },
  };
}

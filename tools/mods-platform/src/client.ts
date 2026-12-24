export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const input = (id: string) => el<HTMLInputElement>(id);
export function notice(text: string, error = false) {
  el('message').textContent = text;
  el('message').dataset.error = String(error);
}
export async function request<T>(path: string, method = 'GET', value?: object): Promise<T> {
  const response = await fetch('/v1/admin/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error?.message || '请求失败，请检查网络或重新登录');
  return data;
}
export function run(fn: () => Promise<unknown>) {
  return () => void fn().catch((e) => notice(e.message || '操作失败', true));
}
export const size = (bytes: number) =>
  bytes >= 1048576
    ? (bytes / 1048576).toFixed(2) + ' MiB'
    : bytes >= 1024
      ? (bytes / 1024).toFixed(1) + ' KiB'
      : bytes + ' B';

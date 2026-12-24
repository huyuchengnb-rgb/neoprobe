export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function check(condition: unknown, status = 400, message = '请检查输入内容'): asserts condition {
  if (!condition) throw new Problem(status, message);
}
export function found<T>(value: T | null | undefined): T {
  check(value != null, 404, '内容不存在或尚未发布');
  return value;
}
export function sql(env: Env, query: string, ...args: unknown[]) {
  return env.DB.prepare(query).bind(...args);
}
export function audit(env: Env, email: string, action: string, id: string) {
  return sql(
    env,
    'INSERT INTO admin_audit_logs(actor,action,target,created_at) VALUES(?,?,?,?)',
    email,
    action,
    id,
    Date.now(),
  );
}
export type Fields = Record<string, unknown>;
export function field(value: unknown, max: number, required = false) {
  check(
    typeof value === 'string' &&
      value.length <= max &&
      (!required || value.trim()) &&
      !value.includes('\0'),
  );
  return value.trim();
}
export async function body(req: Request) {
  check(
    req.headers.get('content-type')?.split(';')[0].trim() === 'application/json',
    415,
    '需要 JSON 请求',
  );
  const len = Number(req.headers.get('content-length'));
  check(len > 0 && len <= 65536 && !req.headers.has('content-encoding'), 413, '请求体应在 64 KiB 以内');
  const obj = await req.json<Fields>().catch(() => null);
  check(obj && typeof obj === 'object' && !Array.isArray(obj));
  return obj;
}
export function metadata(input: Fields) {
  const limits = {
    title: 100,
    summary: 320,
    description: 5000,
    category: 40,
    tags: 240,
    game: 80,
    gameVersion: 100,
    compatibility: 1500,
    install: 3000,
    notes: 2000,
  };
  return Object.fromEntries(
    Object.entries(limits).map(([key, max]) => [
      key,
      field(input[key] ?? '', max, ['title', 'category'].includes(key)),
    ]),
  );
}

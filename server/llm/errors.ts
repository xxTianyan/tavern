// Turns low-level failures into short Chinese messages for the reader.
export function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? `${err.message} ${(err.cause as Error | undefined)?.message ?? ''}` : String(err);
  if (/fetch failed|ECONNREFUSED|EHOSTUNREACH|ENOTFOUND|ECONNRESET|socket/i.test(msg)) {
    return '连不上本地模型，请确认 Windows 上的 KoboldCpp 已经打开';
  }
  if (/timeout|timed out|aborted/i.test(msg)) return '模型太久没有响应，请稍后再试';
  const status = msg.match(/模型服务返回 (\d+)/);
  if (status) return `模型服务出错（错误码 ${status[1]}），请稍后再试`;
  if (/JSON|Unexpected token|Unexpected end/i.test(msg)) return '模型输出的格式不对，请再试一次';
  if (/[一-鿿]/.test(msg)) return msg;
  return '出了点问题，请再试一次';
}

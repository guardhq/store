/** Downloads a file from one of `hosts` over HTTPS. Returns `null` when it can't, or when the file is over `maxBytes` */
export async function download(
  url: string,
  options: { maxBytes: number; timeoutMs: number; hosts: readonly string[] },
): Promise<Buffer | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !options.hosts.includes(parsed.hostname)) return null;
  try {
    const response = await fetch(parsed, { signal: AbortSignal.timeout(options.timeoutMs), redirect: 'error' });
    if (!response.ok || !response.body || Number(response.headers.get('content-length') ?? 0) > options.maxBytes)
      return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > options.maxBytes) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } catch {
    return null;
  }
}

export type TemplateValues = Readonly<Record<string, string | number | null | undefined>>;
export type TemplateBlocks = Readonly<Record<string, (inner: string) => string>>;

const BLOCK = /\{(\w+):((?:[^{}]|\{[^{}]*\})*)\}/g;
const VARIABLE = /\{([\w.]+)\}/g;

const PING = /@(?:everyone|here)|<@&\d+>/g;
const ROLE_PING = /<@&\d+>/g;

const own = <V>(map: Readonly<Record<string, V>>, key: string) => (Object.hasOwn(map, key) ? map[key] : undefined);

// Only pings typed in the template or given by a `mention` variable go through. The rest, like a nickname that
// reads `<@&role>`, would skip the checks made when the template was saved
export function renderTemplate(template: string, values: TemplateValues, blocks: TemplateBlocks = {}): string {
  const allowed = new Set<string>(template.match(PING));
  const filled = template
    .replace(BLOCK, (match, name: string, inner: string) => own(blocks, name)?.(inner) ?? match)
    .replace(VARIABLE, (match, key: string) => {
      const value = own(values, key) ?? own(values, key.toLowerCase());
      if (value === undefined || value === null) return match;
      const text = String(value);
      if (/(^|\.)mention$/i.test(key)) for (const ping of text.match(ROLE_PING) ?? []) allowed.add(ping);
      return text;
    });
  return filled.replace(PING, (ping) => (allowed.has(ping) ? ping : ping.replace('@', '@\u200b')));
}

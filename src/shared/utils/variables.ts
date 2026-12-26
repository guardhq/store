const VARIABLE_GROUPS: Record<string, string> = {
  member: 'The Member',
  members: 'The Members',
  server: 'The Server',
  guild: 'The Server',
  creator: 'The Creator',
  claimer: 'The Claimer',
  owner: 'The Owner',
  ticket: 'The Ticket',
  channel: 'The Channel',
  menu: 'The Menu',
  role: 'Their Roles',
  support: 'Support Roles',
  required: 'Required Roles',
  blocked: 'Blocked Roles',
  cooldown: 'The Cooldown',
  post: 'The Post',
  alert: 'The Alert',
  suggestion: 'The Suggestion',
};
const VARIABLE_NOTES: Record<string, string> = {
  mention: '{mention}',
  name: '{p} name',
  username: '{p} username',
  displayname: '{p} display name',
  nickname: '{p} nickname',
  nick: '{p} nickname',
  id: '{p} ID',
  userid: '{p} ID',
  age: '{p} new age',
  joinposition: 'which member they are',
  membercount: 'how many members',
  rules: 'the rules channel',
  level: 'the new level',
  oldlevel: 'the level before',
  xp: '{p} XP',
  oldxp: '{p} XP before',
  xpneeded: 'XP for the next level',
  levelgained: 'levels gained',
  xpgained: 'XP gained',
  count: 'the number',
  number: 'the number',
  random: 'a random number',
  highest: '{p} highest role',
  hoist: '{p} shown role',
  privacy: 'the privacy mode',
  alpha: 'the number as a letter',
  exponent: 'the number written small',
  description: '{p} description',
  mode: '{p} mode',
  modedesc: 'what the mode does',
  roles: 'the roles',
  channel: 'links the channel',
  createdat: 'when it was opened',
  tickets: '{p} open tickets',
  s: 'an s for more than one',
  timeat: 'when they can open one',
  timeago: 'how long until then',
  priority: 'a line when the post is prioritized',
  after: 'how long before Alert works',
};
const PEOPLE = new Set([
  'member',
  'members',
  'creator',
  'claimer',
  'owner',
  'role',
  'support',
  'required',
  'blocked',
  '',
]);

export interface VariableLabels {
  groups?: Readonly<Record<string, string>>;
  notes?: Readonly<Record<string, string>>;
  people?: readonly string[];
}

/** `labels` adds a bot's own variables to the shared ones */
export function createVariablesHint(labels: VariableLabels = {}) {
  const headings = { ...VARIABLE_GROUPS, ...labels.groups };
  const notes = { ...VARIABLE_NOTES, ...labels.notes };
  const people = new Set([...PEOPLE, ...(labels.people ?? [])]);
  return (variables: readonly string[], blocks: readonly string[] = []): string => {
    const groups = new Map<string, string[]>();
    for (const name of variables) {
      const dot = name.indexOf('.');
      const prefix = dot === -1 ? '' : name.slice(0, dot);
      const note = notes[name.slice(dot + 1).toLowerCase()]
        ?.replaceAll('{p}', people.has(prefix) ? 'their' : 'its')
        .replaceAll('{mention}', people.has(prefix) ? 'pings them' : 'links it');
      const heading = headings[prefix] ?? 'Variables';
      groups.set(heading, [...(groups.get(heading) ?? []), `\`{${name}}\`${note ? ` · ${note}` : ''}`]);
    }
    if (blocks.length)
      groups.set(
        'Blocks',
        blocks.map((name) => `\`{${name}:text}\` · the text, only when it applies`),
      );
    return [...groups].map(([heading, lines]) => `### ${heading}\n${lines.join('\n')}`).join('\n');
  };
}

export const variablesHint = createVariablesHint();

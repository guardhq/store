import { acknowledge, CUSTOM_ID_PREFIX, MAX_CUSTOM_ID_LENGTH, Page, PanelInteraction, parseCustomId, Route } from './panel';
import { settingsPermission, settingsText } from './theme';
import { assertPermissions } from '../shared/utils/guards';
import { panelContext, renderContext } from './context';
import { UserError } from '../shared/errors';
import type { Guild } from 'discord.js';


const MIN_ARG_LENGTH = 40;

type RouteSource = Route | { readonly routes: readonly Route[] };

/** The pages and actions of the settings panel. Every button, menu and modal has its route in its custom id, and `handle` runs that route */
export class RouteStore {
  readonly #routes = new Map<string, Route>();

  /** Takes routes, and anything with a `routes` list: sections, forms, collections, modals */
  register(...sources: (RouteSource | null | undefined | false)[]) {
    for (const source of sources) {
      if (!source) continue;
      for (const route of 'routes' in source ? source.routes : [source]) this.#add(route);
    }
    return this;
  }

  list(): Route[] {
    return [...this.#routes.values()];
  }

  render(page: Page, guild: Guild, arg = '') {
    return page.render(renderContext(guild), arg);
  }

  async handle(interaction: PanelInteraction) {
    assertPermissions(interaction.member, settingsPermission(), 'change the settings');

    const parsed = parseCustomId(interaction.customId);
    const route = parsed && this.#routes.get(parsed.route);
    if (!route) throw new UserError(settingsText('outdated'));

    const values = interaction.isAnySelectMenu() ? [...interaction.values] : [];
    if (route.kind === 'page') {
      const arg = parsed.arg || (values[0] ?? '');
      // Acknowledged first, so a page that reads the database can't miss Discord's 3-second deadline
      await acknowledge(interaction);
      return panelContext(interaction, arg, values).show(route, arg);
    }

    if (route.defer || interaction.isModalSubmit()) await acknowledge(interaction);
    await route.run(panelContext(interaction, parsed.arg, values));
    await acknowledge(interaction);
  }

  #add(route: Route) {
    if (this.#routes.has(route.route)) throw new Error(`The settings route "${route.route}" is registered twice.`);
    if (`${CUSTOM_ID_PREFIX}:${route.route}:`.length > MAX_CUSTOM_ID_LENGTH - MIN_ARG_LENGTH)
      throw new Error(`The settings route "${route.route}" is too long.`);
    this.#routes.set(route.route, route);
  }
}

import { divider, EXIT_ROUTE, HOME_ROUTE, itemRow, navButtons, navOption, openButton, text, view, withEmoji } from './view';
import { ButtonBuilder, ButtonStyle, type Guild, SectionBuilder, StringSelectMenuBuilder } from 'discord.js';
import { customId, defineAction, definePage, type Page, pageLink, type Route } from './panel';
import { BotModule, type ModuleContext } from '../modules/BotModule';
import { categoryRoute, type SettingsSection } from './forms/form';
import { emojis, settingsCategories } from './theme';
import { branch, button } from '../shared/ui';
import { truncate } from '../shared/utils';
import { RouteStore } from './RouteStore';
import { brand } from '../shared/brand';
import { closePanel } from './idle';
import { navigate } from './blocks';


interface SettingsProvider {
  readonly settingsSection: SettingsSection;
}

/** What the home page's two extra buttons do. A button without one is shown greyed out */
export interface SettingsHomeOptions {
  setup?: { readonly open: Route; readonly routes: readonly Route[] };
  exportData?: Route;
}

function isSettingsProvider(value: unknown): value is SettingsProvider {
  return typeof value === 'object' && value !== null && 'settingsSection' in value;
}

/** The settings panel, made of the sections of the bot's modules */
export class SettingsModule extends BotModule {
  public readonly router: RouteStore;
  public readonly home: Page;
  public readonly sections: readonly SettingsSection[];

  constructor(ctx: ModuleContext, modules: Record<string, unknown>, homeOptions: SettingsHomeOptions = {}) {
    super(ctx, 'settings', 'blue');
    const order = settingsCategories().map(([category]) => category);
    this.sections = Object.values(modules)
      .filter(isSettingsProvider)
      .map((module) => module.settingsSection)
      .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.order - b.order);

    const home = homePage(this.sections, homeOptions);
    this.home = home.page;
    const exit = defineAction(EXIT_ROUTE, async (ctx) => {
      if (ctx.interaction.message) ctx.client.componentsModule.cancelIdle(ctx.interaction.message.id);
      await closePanel(ctx.interaction);
    });

    this.router = new RouteStore().register(
      ...home.routes,
      exit,
      ...this.sections.flatMap((section) => section.routes),
    );
  }

  open(guild: Guild) {
    return this.router.render(this.home, guild);
  }
}

function sectionEntry(section: SettingsSection, status: boolean | null, summary: string) {
  const name = withEmoji(section.emoji, `**${section.title}**`);
  const lines = [...(status === null ? [] : [status ? '**On**' : '**Off**']), summary.split('\n')[0]!];
  return new SectionBuilder()
    .addTextDisplayComponents(text([name, branch(lines)].join('\n')))
    .setButtonAccessory(openButton(section.page));
}

function homePage(
  sections: readonly SettingsSection[],
  { setup, exportData }: SettingsHomeOptions,
): { page: Page; routes: Route[] } {
  const groups = settingsCategories().map(([category, info]) => ({
    category,
    info,
    sections: sections.filter((section) => section.category === category),
  })).filter((group) => group.sections.length);
  const home = pageLink(HOME_ROUTE);
  const { guideUrl } = brand();

  const pages = groups.map(({ category, info, sections: members }) => {
    if (info.direct) {
      const [only] = members;
      return {
        label: only!.title,
        emoji: only!.emoji,
        description: info.menu,
        names: info.menu,
        page: only!.page,
        routes: [] as Route[],
      };
    }
    if (members.length > 25) throw new Error(`The ${category} menu holds 25 sections, not ${members.length}.`);
    const page = definePage(categoryRoute(category), async (ctx) => {
      const [summaries, statuses] = await Promise.all([
        Promise.all(members.map((section) => section.summary?.(ctx).catch(() => null) ?? null)),
        Promise.all(members.map((section) => section.status?.(ctx).catch(() => null) ?? null)),
      ]);
      return view({
        path: ['Settings', info.name],
        emoji: info.emoji,
        description: info.description,
        items: members.map((section, i) =>
          sectionEntry(section, statuses[i] ?? null, summaries[i] ?? section.description),
        ),
        nav: navButtons({ page: home }),
      });
    });
    return {
      label: info.name,
      emoji: info.emoji,
      description: info.menu,
      names: members.map((section) => section.title).join(' · '),
      page,
      routes: [page],
    };
  });

  const choose = navigate(
    `${HOME_ROUTE}.go`,
    pages.map(({ page }) => page),
  );
  const page = definePage(HOME_ROUTE, async () => {
    const lines = pages.map((entry) => `${withEmoji(entry.emoji, `**${entry.label}**`)}\n-# ${entry.names}`);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(choose.customId())
      .setPlaceholder('Pick a category')
      .setOptions(
        pages.map((entry) =>
          navOption(entry.page, entry.label, {
            emoji: entry.emoji,
            description: truncate(entry.description, 50),
          }),
        ),
      );
    return view({
      path: ['Settings'],
      emoji: emojis.wrench,
      description: 'Everything saves as soon as you change it.',
      button: button(setup?.open.customId() ?? customId(`${HOME_ROUTE}.setup`), 'Quick Setup', {
        emoji: emojis.sparklesYellow,
        disabled: !setup,
      }),
      items: [...lines.flatMap((line, i) => (i ? [divider(), text(line)] : [text(line)])), itemRow(menu)],
      nav: [
        ...navButtons(null),
        guideUrl
          ? new ButtonBuilder()
              .setStyle(ButtonStyle.Link)
              .setURL(guideUrl)
              .setLabel('Guide')
              .setEmoji(emojis.backpack)
          : null,
        button(exportData?.customId() ?? customId(`${HOME_ROUTE}.export`), 'Export Data', {
          emoji: emojis.shop,
          disabled: !exportData,
        }),
      ],
    });
  });

  return {
    page,
    routes: [
      page,
      choose,
      ...pages.flatMap((entry) => entry.routes),
      ...(setup?.routes ?? []),
      ...(exportData ? [exportData] : []),
    ],
  };
}

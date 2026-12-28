import { defineConfig } from 'tsup';


export default defineConfig({
  entry: {
    index: 'src/index.ts',
    jobs: 'src/jobs/index.ts',
    discord: 'src/discord.ts',
    schema: 'src/schema.ts',
    emojis: 'src/emojis/index.ts',
    ui: 'src/shared/ui/index.ts',
    utils: 'src/shared/utils/index.ts',
    settings: 'src/settings/index.ts',
  },
  format: ['esm', 'cjs'],
  target: 'node22',
  outDir: 'build',
  dts: true,
  clean: true,
  // Shared chunks keep one copy of module state (registered emojis, UserError) across entry points
  splitting: true,
});

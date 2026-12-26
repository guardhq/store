/**
 * Each bot fills these in, so the panel knows its settings and categories:
 * `declare module '@guardhq/store/settings' { interface SettingsFeatures { welcome: WelcomeSettings } }`
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SettingsFeatures {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SettingsCategories {}

export type SettingsFeature = keyof SettingsFeatures & string;
export type SettingsOf<F extends SettingsFeature> = SettingsFeatures[F];
export type SettingsPatch<F extends SettingsFeature> = Partial<Omit<SettingsOf<F>, 'id'>>;
export type SettingsCategory = keyof SettingsCategories & string;

// Core data model shared by the editor (browser) and the publishing server (Node).
// A site is plain JSON: pages -> blocks -> props + style. Everything is validated by normSite().

export interface ThemeColors {
  primary: string;
  secondary: string;
  accent: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
}

export interface ThemeFonts {
  heading: string; // Google Font family name or "system"
  body: string;
  hw?: string; // heading weights to load, e.g. "600;700"
  bw?: string; // body weights to load
  hwt?: number; // CSS font-weight for headings
}

export interface Theme {
  colors: ThemeColors;
  fonts: ThemeFonts;
  radius: number; // px, 0-40
  spacing: 'compact' | 'cozy' | 'airy';
  buttonStyle: 'solid' | 'outline' | 'pill' | 'gradient';
  shadow: 'none' | 'soft' | 'bold';
  mode: 'light' | 'dark' | 'auto';
  anim: 'none' | 'subtle' | 'lively';
  glass?: boolean;
  art?: 'blobs' | 'mesh' | 'arches' | 'grid' | 'waves' | 'geo'; // generated artwork direction
}

export type Device = 'mobile' | 'tablet' | 'desktop';

export interface BlockStyle {
  bg?: 'default' | 'surface' | 'primary' | 'dark' | 'gradient' | 'image';
  bgImage?: string;
  padY?: 'none' | 's' | 'm' | 'l' | 'xl';
  align?: 'left' | 'center';
  width?: 'narrow' | 'normal' | 'wide' | 'full';
  hideOn?: Device[];
  anim?: 'none' | 'fade' | 'rise' | 'zoom';
  anchor?: string;
  className?: string;
}

export interface Block {
  id: string;
  type: string;
  props: Record<string, any>;
  style?: BlockStyle;
}

export interface PageSEO {
  title?: string;
  description?: string;
  ogImage?: string;
  noindex?: boolean;
}

export interface Page {
  id: string;
  slug: string; // '' = home
  title: string;
  inNav?: boolean;
  seo?: PageSEO;
  blocks: Block[];
}

export interface Business {
  name: string;
  industry?: string;
  tagline?: string;
  phone?: string;
  email?: string;
  whatsapp?: string;
  address?: string;
  city?: string;
  country?: string;
  hours?: string;
  logo?: string;
  currency?: string;
  social?: Record<string, string>;
}

export interface SiteSettings {
  lang: string;
  favicon?: string;
  customCode?: { css?: string; head?: string; bodyEnd?: string };
  plugins?: Record<string, Record<string, any>>;
  pwa?: { enabled: boolean; name?: string; shortName?: string; themeColor?: string; bgColor?: string; icon?: string };
  app?: { androidPackage?: string; androidSha256?: string[]; iosTeamId?: string; iosBundleId?: string; iosAppStoreId?: string };
  branding?: { hideBadge?: boolean };
  seo?: { siteTitle?: string; defaultDescription?: string; ogImage?: string };
  actionBar?: { enabled: boolean; bookText?: string; bookLink?: string }; // phone-only bottom bar: Call / WhatsApp / Book
}

export interface SiteDoc {
  version: 1;
  name: string;
  business: Business;
  theme: Theme;
  pages: Page[];
  settings: SiteSettings;
}

export interface RenderOptions {
  mode: 'publish' | 'preview' | 'export';
  baseUrl?: string; // absolute origin of the published site, e.g. https://cafe.example.site
  formAction?: string;
  formToken?: (blockId: string) => string;
  sentBlockId?: string;
  errorBlockId?: string; // form that failed validation (shows a hint)
  buyHref?: (blockId: string, index: number) => string;
  pluginHtml?: { head: string; body: string };
  extraHead?: string;
  allowCustomCode?: boolean;
  basePath?: string; // site served under a path prefix (e.g. /s/my-site) instead of its own host
  badge?: { text: string; url: string } | null;
  mediaBase?: string; // used by static export to make /media/ URLs absolute
  turnstileSiteKey?: string;
  /** Show maps and videos as still pictures (for frames that cannot run scripts: the editor and template previews). */
  stillEmbeds?: boolean;
}

export type FieldType =
  | 'text' | 'textarea' | 'richtext' | 'image' | 'url' | 'select' | 'number' | 'toggle' | 'color' | 'list' | 'code';

export interface Field {
  key: string;
  label: string;
  type: FieldType;
  options?: { value: string; label: string }[];
  fields?: Field[]; // for list items
  itemLabel?: string; // which item key to show in list headers
  placeholder?: string;
  help?: string;
  max?: number;
}

export interface Ctx {
  site: SiteDoc;
  page: Page;
  theme: Theme;
  opts: RenderOptions;
  edit: boolean;
  h1: { used: boolean };
  nav: { href: string; label: string; current: boolean }[];
  href: (slug: string) => string;
  base: string;
}

export interface BlockDef {
  type: string;
  name: string;
  icon: string;
  category: 'Header' | 'Hero' | 'Content' | 'Media' | 'Social proof' | 'Commerce' | 'Forms' | 'Layout' | 'Advanced' | 'Footer';
  description: string;
  defaults: () => Record<string, any>;
  defaultStyle?: BlockStyle;
  fields: Field[];
  render: (b: Block, ctx: Ctx) => string;
}

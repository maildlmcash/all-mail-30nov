import type { ThemeColors, Theme } from '@aiw/renderer';

export interface Palette { id: string; name: string; mood: Mood; colors: ThemeColors }
export type Mood = 'light' | 'pastel' | 'vibrant' | 'earthy' | 'luxury' | 'dark' | 'minimal' | 'festive';
export const MOODS: Mood[] = ['light', 'pastel', 'vibrant', 'earthy', 'luxury', 'dark', 'minimal', 'festive'];

// [id, name, mood, primary, secondary, accent, bg, surface, text, muted]
const P: [string, string, Mood, string, string, string, string, string, string, string][] = [
  ['ocean', 'Ocean', 'light', '#0E7490', '#0369A1', '#F59E0B', '#FFFFFF', '#F0F9FF', '#0F172A', '#475569'],
  ['indigo', 'Indigo', 'light', '#4F46E5', '#7C3AED', '#F43F5E', '#FFFFFF', '#EEF2FF', '#111827', '#4B5563'],
  ['emerald', 'Emerald', 'light', '#059669', '#0D9488', '#F97316', '#FFFFFF', '#ECFDF5', '#0F172A', '#475569'],
  ['sunset', 'Sunset', 'vibrant', '#EA580C', '#DB2777', '#FACC15', '#FFFBF5', '#FFF1E6', '#1C1917', '#57534E'],
  ['rose', 'Rose', 'light', '#E11D48', '#9D174D', '#F59E0B', '#FFFFFF', '#FFF1F2', '#1F1720', '#6B5F66'],
  ['royal', 'Royal blue', 'light', '#1D4ED8', '#1E3A8A', '#FBBF24', '#FFFFFF', '#EFF6FF', '#0B1220', '#475569'],
  ['forest', 'Forest', 'earthy', '#166534', '#15803D', '#CA8A04', '#FCFDF7', '#F0F7EC', '#14231A', '#4D5B50'],
  ['terracotta', 'Terracotta', 'earthy', '#C2410C', '#9A3412', '#0F766E', '#FFFAF5', '#FBEDE3', '#2A1A12', '#6B5A50'],
  ['lavender', 'Lavender', 'pastel', '#7C3AED', '#A855F7', '#10B981', '#FFFFFF', '#F5F3FF', '#1E1B2E', '#5B5670'],
  ['mint', 'Mint', 'pastel', '#0F9F74', '#14B8A6', '#6366F1', '#FFFFFF', '#ECFDF5', '#0F1F1A', '#4A5D57'],
  ['slate', 'Slate', 'minimal', '#334155', '#0F172A', '#3B82F6', '#FFFFFF', '#F1F5F9', '#0F172A', '#64748B'],
  ['mono', 'Mono', 'minimal', '#111111', '#444444', '#E11D48', '#FFFFFF', '#F5F5F5', '#111111', '#6B6B6B'],
  ['sand', 'Sand', 'earthy', '#A16207', '#78350F', '#0E7490', '#FFFDF7', '#F7F1E3', '#292117', '#6E6252'],
  ['olive', 'Olive', 'earthy', '#4D7C0F', '#3F6212', '#B45309', '#FBFDF6', '#F1F5E6', '#1A2310', '#5A6450'],
  ['coffee', 'Coffee', 'earthy', '#7C4A2D', '#4A2C1A', '#D97706', '#FFFBF6', '#F5EDE4', '#24170F', '#6D5C51'],
  ['clay', 'Clay', 'earthy', '#B45309', '#92400E', '#1D4ED8', '#FFFCF7', '#FAF0E1', '#2B1E12', '#6F6253'],
  ['blush', 'Blush', 'pastel', '#DB2777', '#F472B6', '#8B5CF6', '#FFF9FB', '#FDECF3', '#2A1620', '#73606A'],
  ['peach', 'Peach', 'pastel', '#EA580C', '#FB923C', '#0EA5E9', '#FFFBF7', '#FFEFE3', '#2B1C12', '#74655A'],
  ['sky', 'Sky', 'pastel', '#0284C7', '#38BDF8', '#F472B6', '#F9FDFF', '#E7F6FD', '#0C1D2B', '#577083'],
  ['lilac', 'Lilac', 'pastel', '#9333EA', '#C084FC', '#22C55E', '#FDFAFF', '#F3E8FF', '#22142E', '#6A5C78'],
  ['sage', 'Sage', 'pastel', '#3F7D5C', '#6FA287', '#E07A5F', '#FAFCF9', '#EAF2EC', '#17241D', '#5C6E63'],
  ['butter', 'Butter', 'pastel', '#A16207', '#CA8A04', '#2563EB', '#FFFEF5', '#FEF9C3', '#262005', '#6B6440'],
  ['electric', 'Electric', 'vibrant', '#2563EB', '#9333EA', '#F43F5E', '#FFFFFF', '#F5F7FF', '#0B1020', '#4B5470'],
  ['citrus', 'Citrus', 'vibrant', '#4D7C0F', '#CA8A04', '#EC4899', '#FFFFFF', '#F7FEE7', '#1A2005', '#5A6340'],
  ['flamingo', 'Flamingo', 'vibrant', '#DB2777', '#F97316', '#06B6D4', '#FFFFFF', '#FDF2F8', '#26101C', '#6E5463'],
  ['tropical', 'Tropical', 'vibrant', '#0891B2', '#16A34A', '#F97316', '#FFFFFF', '#ECFEFF', '#082028', '#4E6670'],
  ['candy', 'Candy', 'vibrant', '#C026D3', '#6366F1', '#FACC15', '#FFFFFF', '#FAF5FF', '#221029', '#67576E'],
  ['fire', 'Fire', 'vibrant', '#DC2626', '#EA580C', '#FACC15', '#FFFFFF', '#FEF2F2', '#220C0C', '#6E5050'],
  ['lime', 'Neon lime', 'vibrant', '#4D7C0F', '#16A34A', '#A855F7', '#FFFFFF', '#F7FEE7', '#121A05', '#586048'],
  ['cobalt', 'Cobalt', 'vibrant', '#1E40AF', '#0EA5E9', '#F59E0B', '#FFFFFF', '#EFF6FF', '#0A1530', '#4D5D7A'],
  ['goldnoir', 'Gold noir', 'luxury', '#C9A227', '#8C6D1F', '#E5D3A1', '#0E0E10', '#17171B', '#F3EFE6', '#A59F92'],
  ['champagne', 'Champagne', 'luxury', '#8C6D2C', '#5C4A26', '#1F2937', '#FFFDF8', '#F6F0E3', '#1F1A12', '#6B6252'],
  ['emeraldluxe', 'Emerald luxe', 'luxury', '#10B981', '#047857', '#D4AF37', '#07130F', '#0E1F19', '#EAF5EF', '#9FB8AC'],
  ['burgundy', 'Burgundy', 'luxury', '#881337', '#4C0519', '#B8932E', '#FFFBFA', '#F8EDEF', '#24070E', '#6E5258'],
  ['navygold', 'Navy & gold', 'luxury', '#1E3A8A', '#172554', '#B8860B', '#FFFFFF', '#F3F5FB', '#0B1430', '#55607E'],
  ['pearl', 'Pearl', 'luxury', '#6D28D9', '#4C1D95', '#B89470', '#FFFFFF', '#F6F3FB', '#1B1530', '#615B73'],
  ['midnight', 'Midnight', 'dark', '#818CF8', '#A78BFA', '#22D3EE', '#0B0F19', '#121829', '#E5E7EB', '#9CA3AF'],
  ['carbon', 'Carbon', 'dark', '#22D3EE', '#3B82F6', '#F472B6', '#0A0A0A', '#151515', '#EDEDED', '#A3A3A3'],
  ['obsidian', 'Obsidian', 'dark', '#FB7185', '#F43F5E', '#FBBF24', '#0C0A0F', '#17131C', '#F4F1F6', '#A79FB0'],
  ['deepforest', 'Deep forest', 'dark', '#34D399', '#10B981', '#FBBF24', '#07110D', '#0F1D17', '#E6F2EC', '#9DB5A9'],
  ['aurora', 'Aurora', 'dark', '#A78BFA', '#22D3EE', '#F472B6', '#0A0B1A', '#13152B', '#EEF0FF', '#A2A6C6'],
  ['ember', 'Ember', 'dark', '#FB923C', '#F97316', '#FDE047', '#120A06', '#1E140E', '#F8EFE8', '#B3A398'],
  ['cyber', 'Cyber', 'dark', '#00E5FF', '#7C3AED', '#FF2E88', '#05060A', '#0E1020', '#E8F7FF', '#8EA3B8'],
  ['inkblue', 'Ink blue', 'dark', '#60A5FA', '#3B82F6', '#FBBF24', '#0B1220', '#111B2E', '#E2E8F0', '#94A3B8'],
  ['saffron', 'Saffron', 'festive', '#EA580C', '#B91C1C', '#15803D', '#FFFBF5', '#FFF1E0', '#2A140A', '#735E4F'],
  ['peacock', 'Peacock', 'festive', '#0F766E', '#1D4ED8', '#D97706', '#FFFFFF', '#ECFDF8', '#0B1F22', '#4F6468'],
  ['henna', 'Henna', 'festive', '#9A3412', '#7C2D12', '#65A30D', '#FFFAF3', '#F8EBDD', '#2A1408', '#705A4A'],
  ['marigold', 'Marigold', 'festive', '#B45309', '#92400E', '#7C3AED', '#FFFCF5', '#FEF3DC', '#2A1D05', '#6F6045'],
  // Quiet palettes for professional services (added with the designer catalog).
  ['graphite', 'Graphite', 'minimal', '#1F2937', '#374151', '#F59E0B', '#FFFFFF', '#F3F4F6', '#111827', '#4B5563'],
  ['stone', 'Stone', 'minimal', '#44403C', '#292524', '#C2410C', '#FFFFFF', '#F5F5F4', '#1C1917', '#57534E'],
  ['paper', 'Paper', 'minimal', '#1D3557', '#457B9D', '#E63946', '#FFFDF8', '#F3F0E8', '#1B1B1B', '#555555'],
  ['steel', 'Steel', 'minimal', '#334E68', '#243B53', '#0E9F9A', '#FFFFFF', '#F0F4F8', '#102A43', '#486581'],
  ['teal', 'Teal', 'light', '#0F766E', '#115E59', '#F59E0B', '#FFFFFF', '#F0FDFA', '#0F172A', '#475569'],
  ['navy', 'Navy', 'light', '#1E3A5F', '#0F2742', '#D4A017', '#FFFFFF', '#F2F6FA', '#0B1726', '#4A5868'],
  ['plum', 'Plum', 'light', '#86198F', '#701A75', '#F59E0B', '#FFFFFF', '#FDF4FF', '#1F1022', '#5E4E63'],
  ['ivory', 'Ivory', 'luxury', '#14532D', '#1F3D2B', '#A67C3D', '#FFFEF9', '#F5F1E6', '#1A1F1A', '#5F655C'],
  ['wine', 'Wine', 'luxury', '#7F1D1D', '#450A0A', '#B8935A', '#FFFCFA', '#F7EDEA', '#230B0B', '#6B5555'],
];
export const PALETTES: Palette[] = P.map(([id, name, mood, primary, secondary, accent, bg, surface, text, muted]) => ({ id, name, mood, colors: { primary, secondary, accent, bg, surface, text, muted } }));

export interface FontPair { id: string; name: string; kind: 'sans' | 'serif' | 'display' | 'devanagari'; heading: string; body: string; hw?: string; bw?: string; hwt: number }
// Weights are the exact ones each Google Font family ships (a wrong weight makes Google Fonts reject the request).
const F: [string, string, FontPair['kind'], string, string, string | undefined, string | undefined, number][] = [
  ['inter', 'Inter', 'sans', 'Inter', 'Inter', '700;800', '400;600', 800],
  ['playfair', 'Playfair + Inter', 'serif', 'Playfair Display', 'Inter', '600;700', '400;600', 700],
  ['poppins', 'Poppins', 'sans', 'Poppins', 'Poppins', '600;700', '400;500', 700],
  ['montserrat', 'Montserrat + Open Sans', 'sans', 'Montserrat', 'Open Sans', '700;800', '400;600', 800],
  ['dmserif', 'DM Serif + DM Sans', 'serif', 'DM Serif Display', 'DM Sans', undefined, '400;600', 400],
  ['spacegrotesk', 'Space Grotesk + Inter', 'sans', 'Space Grotesk', 'Inter', '600;700', '400;600', 700],
  ['outfit', 'Outfit', 'sans', 'Outfit', 'Outfit', '600;700', '400;500', 700],
  ['sora', 'Sora + Inter', 'sans', 'Sora', 'Inter', '600;700', '400;600', 700],
  ['manrope', 'Manrope', 'sans', 'Manrope', 'Manrope', '700;800', '400;600', 800],
  ['jakarta', 'Plus Jakarta Sans', 'sans', 'Plus Jakarta Sans', 'Plus Jakarta Sans', '700;800', '400;600', 800],
  ['fraunces', 'Fraunces + Inter', 'serif', 'Fraunces', 'Inter', '600;700', '400;600', 600],
  ['cormorant', 'Cormorant + Lato', 'serif', 'Cormorant Garamond', 'Lato', '600;700', '400;700', 600],
  ['baskerville', 'Libre Baskerville + Source Sans', 'serif', 'Libre Baskerville', 'Source Sans 3', '400;700', '400;600', 700],
  ['merriweather', 'Merriweather + Lato', 'serif', 'Merriweather', 'Lato', '400;700', '400;700', 700],
  ['lora', 'Lora + Nunito Sans', 'serif', 'Lora', 'Nunito Sans', '600;700', '400;600', 600],
  ['bebas', 'Bebas Neue + Montserrat', 'display', 'Bebas Neue', 'Montserrat', undefined, '400;600', 400],
  ['oswald', 'Oswald + Roboto', 'display', 'Oswald', 'Roboto', '500;600', '400;500', 600],
  ['archivo', 'Archivo Black + Archivo', 'display', 'Archivo Black', 'Archivo', undefined, '400;600', 400],
  ['syne', 'Syne + Inter', 'display', 'Syne', 'Inter', '700;800', '400;600', 800],
  ['righteous', 'Righteous + Poppins', 'display', 'Righteous', 'Poppins', undefined, '400;500', 400],
  ['baloo', 'Baloo 2 + Nunito', 'devanagari', 'Baloo 2', 'Nunito', '600;700', '400;600', 700],
  ['hind', 'Hind', 'devanagari', 'Hind', 'Hind', '600;700', '400;500', 700],
  ['mukta', 'Mukta', 'devanagari', 'Mukta', 'Mukta', '700;800', '400;600', 800],
  ['tiro', 'Tiro Devanagari + Mukta', 'devanagari', 'Tiro Devanagari Hindi', 'Mukta', undefined, '400;600', 400],
  ['yatra', 'Yatra One + Hind', 'devanagari', 'Yatra One', 'Hind', undefined, '400;500', 400],
  ['raleway', 'Raleway', 'sans', 'Raleway', 'Raleway', '700;800', '400;500', 800],
  ['quicksand', 'Quicksand', 'sans', 'Quicksand', 'Quicksand', '600;700', '400;500', 700],
  ['josefin', 'Josefin Sans', 'sans', 'Josefin Sans', 'Josefin Sans', '600;700', '400;600', 700],
  ['abril', 'Abril Fatface + Lato', 'display', 'Abril Fatface', 'Lato', undefined, '400;700', 400],
  ['unbounded', 'Unbounded + Manrope', 'display', 'Unbounded', 'Manrope', '600;700', '400;600', 700],
];
export const FONTS: FontPair[] = F.map(([id, name, kind, heading, body, hw, bw, hwt]) => ({ id, name, kind, heading, body, hw, bw, hwt }));

export interface StylePreset { id: string; name: string; theme: Pick<Theme, 'radius' | 'spacing' | 'buttonStyle' | 'shadow' | 'anim' | 'glass'> }
export const STYLES: StylePreset[] = [
  { id: 'soft', name: 'Soft', theme: { radius: 16, spacing: 'cozy', buttonStyle: 'solid', shadow: 'soft', anim: 'subtle', glass: false } },
  { id: 'sharp', name: 'Sharp', theme: { radius: 3, spacing: 'cozy', buttonStyle: 'solid', shadow: 'none', anim: 'subtle', glass: false } },
  { id: 'pill', name: 'Pill', theme: { radius: 22, spacing: 'airy', buttonStyle: 'pill', shadow: 'soft', anim: 'subtle', glass: false } },
  { id: 'outline', name: 'Outline', theme: { radius: 10, spacing: 'cozy', buttonStyle: 'outline', shadow: 'none', anim: 'subtle', glass: false } },
  { id: 'gradient', name: 'Gradient', theme: { radius: 18, spacing: 'airy', buttonStyle: 'gradient', shadow: 'bold', anim: 'lively', glass: false } },
  { id: 'compact', name: 'Compact', theme: { radius: 8, spacing: 'compact', buttonStyle: 'solid', shadow: 'soft', anim: 'none', glass: false } },
  { id: 'editorial', name: 'Editorial', theme: { radius: 0, spacing: 'airy', buttonStyle: 'outline', shadow: 'none', anim: 'subtle', glass: false } },
  { id: 'glass', name: 'Glass', theme: { radius: 22, spacing: 'cozy', buttonStyle: 'gradient', shadow: 'soft', anim: 'lively', glass: true } },
];

export const HEROES = ['split', 'centered', 'cover', 'minimal'] as const;
export type HeroVariant = (typeof HEROES)[number];

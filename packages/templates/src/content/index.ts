import type { ContentBank } from './types';
import { FOOD } from './food';
import { BEAUTY_HEALTH } from './beauty-health';
import { EDUCATION_PROPERTY } from './education-property';
import { PROFESSIONAL_TECH } from './professional-tech';
import { CREATIVE_EVENTS } from './creative-events';
import { RETAIL_SERVICES } from './retail-services';

export type { ContentBank, Hero, Service, Member, Review, Offer } from './types';

/** Hand-written content for all 30 industries, keyed by industry id. */
export const CONTENT: Record<string, ContentBank> = { ...FOOD, ...BEAUTY_HEALTH, ...EDUCATION_PROPERTY, ...PROFESSIONAL_TECH, ...CREATIVE_EVENTS, ...RETAIL_SERVICES };

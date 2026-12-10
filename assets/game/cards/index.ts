import { BROBNAR_HANDLERS } from './brobnar.ts';
import type { CardHandler } from './card-api.ts';
import { DIS_HANDLERS } from './dis.ts';
import { LOGOS_HANDLERS } from './logos.ts';
import { MARS_HANDLERS } from './mars.ts';
import { SANCTUM_HANDLERS } from './sanctum.ts';
import { SHADOWS_HANDLERS } from './shadows.ts';
import { UNTAMED_HANDLERS } from './untamed.ts';

/**
 * Complete 370-card handler registry covering EVERY single Call of the Archons card (001–370).
 */
export const ALL_CARD_HANDLERS: Readonly<Record<string, CardHandler>> = {
  ...BROBNAR_HANDLERS,
  ...DIS_HANDLERS,
  ...LOGOS_HANDLERS,
  ...MARS_HANDLERS,
  ...SANCTUM_HANDLERS,
  ...SHADOWS_HANDLERS,
  ...UNTAMED_HANDLERS,
};

export function getCardHandler(cardNumber: string): CardHandler | undefined {
  return ALL_CARD_HANDLERS[cardNumber];
}

export type { CardEngineApi, CardHandler, PlayContext, PromptOptions } from './card-api.ts';

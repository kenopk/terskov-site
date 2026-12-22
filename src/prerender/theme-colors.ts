/**
 * Цвет бумаги двух тем (design-tokens.json → theme.*.paper) для meta theme-color:
 * скрипт в <head> ставит цвет темы до первой отрисовки, src/ui/theme.ts — при смене.
 */
import { theme } from '../../design-tokens.json';

export const light: string = theme.light.paper.value;
export const dark: string = theme.dark.paper.value;

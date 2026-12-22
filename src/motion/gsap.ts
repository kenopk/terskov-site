/**
 * GSAP + плагины. Лицензионные комментарии GSAP (Standard License) сохраняются
 * в сборке — их не вырезаем (docs/research/libraries.md).
 * Кривые motion-tokens.json регистрируются через CustomEase под своими именами:
 * ease: 'lift' | 'glide' | 'arrive' | 'settle' | 'draw' | 'fold' | 'tap' | 'drift'.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { CustomEase } from 'gsap/CustomEase';
import { T, type EaseName } from './env';

gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);

for (const [name, def] of Object.entries(T.easing)) CustomEase.create(name, def.gsap);

ScrollTrigger.config({ ignoreMobileResize: T.scroll.scrollTrigger.ignoreMobileResize });

export const ease = (name: EaseName) => name;

export { gsap, ScrollTrigger, SplitText };

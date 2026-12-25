import { expect, it } from 'vitest';
import { appHeight } from '../src/viewport';

it('Höhe: gemeldeter Wert, aber nie höher als der Bildschirm', () => {
  const ipad = { w: 820, h: 1180 };
  expect(appHeight({ w: 1180, h: 820 }, ipad)).toBe(820);
  expect(appHeight({ w: 1180, h: 1180 }, ipad)).toBe(820);
  expect(appHeight({ w: 820, h: 1180 }, ipad)).toBe(1180);
  expect(appHeight({ w: 820, h: 1300 }, ipad)).toBe(1180);
  expect(appHeight({ w: 1180, h: 720 }, { w: 1180, h: 820 })).toBe(720);
  expect(appHeight({ w: 600, h: 700 }, ipad)).toBe(700);
});

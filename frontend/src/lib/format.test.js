import { expect, test } from 'vitest';
import { formatDistance } from './format';

test('distances that round up to 1000 m are shown in km', () => {
  expect([999.4, 999.5, 1000].map(formatDistance)).toEqual(['999 m', '1.00 km', '1.00 km']);
});

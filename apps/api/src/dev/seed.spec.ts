import { parseNumbers } from './seed';

it('reads the bought numbers, by persona', () => {
  expect(parseNumbers('musa=+15005550001, adamu=+15005550002')).toEqual({
    musa: '+15005550001',
    adamu: '+15005550002',
  });
  expect(parseNumbers(undefined)).toEqual({});
});

it('refuses an unknown landlord, a bad number, or one number used twice', () => {
  expect(() => parseNumbers('ada=+15005550001')).toThrow('ada');
  expect(() => parseNumbers('musa=0803')).toThrow('0803');
  expect(() => parseNumbers('musa=+15005550001,sule=+15005550001')).toThrow('twice');
});

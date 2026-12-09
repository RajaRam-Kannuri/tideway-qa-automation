import { test, expect } from '@playwright/test';
import { defineSettings, setting, SettingsError } from '@tideway/utils/define-settings';

const shape = {
  BASE_URL: setting.url('http://127.0.0.1:8080'),
  MODE: setting.oneOf(['sandbox', 'remote'], 'sandbox'),
  PAGE: setting.optional(),
  CI: setting.flag(),
};

test('defaults apply, and a blank CI variable counts as unset rather than overriding the default', () => {
  expect(defineSettings(shape, { BASE_URL: '', MODE: '  ', CI: '' })).toEqual({
    BASE_URL: 'http://127.0.0.1:8080',
    MODE: 'sandbox',
    PAGE: undefined,
    CI: false,
  });
});

test('values are validated and normalised', () => {
  expect(defineSettings(shape, { BASE_URL: 'https://staging.example.com/', MODE: 'remote', CI: 'true' })).toMatchObject({
    BASE_URL: 'https://staging.example.com',
    MODE: 'remote',
    CI: true,
  });
  expect(defineSettings(shape, { CI: '0' }).CI).toBe(false);
});

test('an invalid setting stops the run with every problem named', () => {
  expect(() => defineSettings(shape, { BASE_URL: 'not a url', MODE: 'prod' })).toThrow(SettingsError);
  expect(() => defineSettings(shape, { BASE_URL: 'not a url', MODE: 'prod' })).toThrow(/BASE_URL[\s\S]*MODE/);
});

test('settings are frozen', () => {
  const s = defineSettings(shape, {});
  expect(Object.isFrozen(s)).toBe(true);
});

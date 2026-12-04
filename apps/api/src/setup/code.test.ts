import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSetupCode, clearSetupCode, createSetupCode } from './code.ts';

test('accepts the current code, however it is typed', () => {
  const code = createSetupCode();
  assert.match(code, /^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
  assert.ok(checkSetupCode(code));
  assert.ok(checkSetupCode(` ${code.toLowerCase().replaceAll('-', ' ')} `));
});

test('rejects wrong, empty and replaced codes', () => {
  const old = createSetupCode();
  createSetupCode();
  assert.equal(checkSetupCode(old), false);
  assert.equal(checkSetupCode(''), false);
});

test('rejects everything once cleared', () => {
  const code = createSetupCode();
  clearSetupCode();
  assert.equal(checkSetupCode(code), false);
  assert.equal(checkSetupCode(''), false);
});

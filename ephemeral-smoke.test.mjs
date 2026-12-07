import test from 'node:test'; import assert from 'node:assert/strict'; import { doubleVal } from './ephemeral-smoke.mjs'; test('doubleVal', () => assert.equal(doubleVal(4), 8));

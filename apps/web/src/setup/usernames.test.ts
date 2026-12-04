import assert from 'node:assert/strict'
import { test } from 'node:test'
import { splitUsernames } from './usernames.ts'

test('splits a pasted list and drops repeats', () => {
  assert.deepEqual(splitUsernames(' @Ada, bob;carl\nada\t dora '), ['ada', 'bob', 'carl', 'dora'])
  assert.deepEqual(splitUsernames(' , \n'), [])
})

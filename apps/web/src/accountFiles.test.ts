import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accountText, accountsText } from './accountFiles.ts'

const site = 'https://ship.example.com'
const ada = { planeName: 'Ada L', username: 'ada', password: 'one' }
const bob = { username: 'bob', password: 'two' }

test('one account has everything needed to sign in', () => {
  const text = accountText(bob, site)
  for (const part of [`Address: ${site}`, 'Username: bob', 'Temporary password: two', 'choose your own password']) {
    assert.ok(text.includes(part), part)
  }
  assert.ok(accountText(ada, site).includes('Ada L'))
})

test('all accounts in one file', () => {
  const text = accountsText([ada, bob], site)
  assert.ok(text.startsWith(accountText(ada, site)))
  assert.ok(text.endsWith(accountText(bob, site)))
})

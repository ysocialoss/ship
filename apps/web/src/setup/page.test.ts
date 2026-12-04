import assert from 'node:assert/strict'
import { test } from 'node:test'
import { choosePage } from './page.ts'

const admin = { isAdmin: true }
const member = { isAdmin: false }

test('a new install starts by creating the admin', () => {
  assert.equal(choosePage({ complete: false, adminExists: false }, null), 'create-admin')
})

test('unfinished setup is only for the admin', () => {
  const status = { complete: false, adminExists: true }
  assert.equal(choosePage(status, null), 'setup-login')
  assert.equal(choosePage(status, admin), 'setup')
  assert.equal(choosePage(status, member), 'waiting')
})

test('finished setup shows the normal app', () => {
  const status = { complete: true, adminExists: true }
  assert.equal(choosePage(status, null), 'login')
  assert.equal(choosePage(status, admin), 'app')
  assert.equal(choosePage(status, member), 'app')
})

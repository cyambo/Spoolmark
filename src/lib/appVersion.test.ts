import assert from 'node:assert/strict'
import { formatAppVersion } from './appVersion'

assert.equal(formatAppVersion('0.1.0', 'abc1234', true), '0.1.0')
assert.equal(formatAppVersion('0.1.0', 'abc1234', false), '0.1.0+abc1234')
assert.equal(formatAppVersion('0.2.0', 'dev', false), '0.2.0+dev')

console.log('appVersion tests passed')

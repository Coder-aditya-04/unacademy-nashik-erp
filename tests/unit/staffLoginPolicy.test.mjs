import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageLogin, checkPassword, checkEmail } from '../../functions/policy.js';

const dir = { role: 'DIRECTOR', centerId: '' };
const mgrCR = { role: 'MANAGER', centerId: 'UN_COLLEGE' };
const counsCR = { role: 'COUNSELOR', centerId: 'UN_COLLEGE' };
const counsNR = { role: 'COUNSELOR', centerId: 'UN_NASHIK_RD' };

test('Director can manage anyone but themselves', () => {
  assert.equal(canManageLogin(dir, 'd', counsNR, 'x'), null);
  assert.equal(canManageLogin(dir, 'd', mgrCR, 'm'), null);
  assert.ok(canManageLogin(dir, 'd', dir, 'd'));
});

test('Manager: own-centre staff only, never Director/Manager/Accounts', () => {
  assert.equal(canManageLogin(mgrCR, 'm', counsCR, 'c'), null);
  assert.ok(canManageLogin(mgrCR, 'm', counsNR, 'c'));
  assert.ok(canManageLogin(mgrCR, 'm', { role: 'MANAGER', centerId: 'UN_COLLEGE' }, 'm2'));
  assert.ok(canManageLogin(mgrCR, 'm', { role: 'DIRECTOR' }, 'd'));
  assert.ok(canManageLogin(mgrCR, 'm', { role: 'ACCOUNTANT', centerId: 'UN_COLLEGE' }, 'a'));
  assert.ok(canManageLogin({ role: 'MANAGER', centerId: '' }, 'm', { role: 'COUNSELOR', centerId: '' }, 'c'));
});

test('Only the Director switches a login off or on', () => {
  assert.equal(canManageLogin(dir, 'd', counsCR, 'c', 'off'), null);
  assert.equal(canManageLogin(dir, 'd', counsCR, 'c', 'on'), null);
  assert.ok(canManageLogin(mgrCR, 'm', counsCR, 'c', 'off'));
  assert.ok(canManageLogin(mgrCR, 'm', counsCR, 'c', 'on'));
  assert.equal(canManageLogin(mgrCR, 'm', counsCR, 'c', 'password'), null);
});

test('Others, switched-off or pending callers are refused', () => {
  assert.ok(canManageLogin(counsCR, 'c', counsCR, 'c2'));
  assert.ok(canManageLogin({ ...dir, isActive: false }, 'd', counsCR, 'c'));
  assert.ok(canManageLogin({ ...dir, verified: false }, 'd', counsCR, 'c'));
  assert.ok(canManageLogin(dir, 'd', null, 'gone'));
});

test('Password and email checks', () => {
  assert.ok(checkPassword('short1'));
  assert.ok(checkPassword('onlyletters'));
  assert.equal(checkPassword('Kap2026new'), null);
  assert.ok(checkEmail('not-an-email'));
  assert.equal(checkEmail('new.manager@gmail.com'), null);
});

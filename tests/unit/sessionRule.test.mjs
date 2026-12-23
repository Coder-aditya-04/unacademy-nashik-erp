import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionAction } from '../../src/utils/sessionRule.js';

const base = { exists: false, fromCache: false, pending: false, confirmed: true, watchedId: 'a', currentId: 'a' };

test('a record the server had and lost is a remote logout', () => {
    assert.equal(sessionAction(base), 'logout');
    // another tab already cleared the id for the same logout
    assert.equal(sessionAction({ ...base, currentId: null }), 'logout');
});
test('no internet never signs anyone out', () => {
    assert.equal(sessionAction({ ...base, fromCache: true }), 'wait');
    assert.equal(sessionAction({ ...base, fromCache: true, confirmed: false }), 'wait');
});
test('a record that was never saved is saved, not a logout', () => {
    assert.equal(sessionAction({ ...base, confirmed: false }), 'register');
});
test('a tab holding an older id follows the new one', () => {
    assert.equal(sessionAction({ ...base, currentId: 'b' }), 'rewatch');
});
test('only the server can confirm a record', () => {
    assert.equal(sessionAction({ ...base, exists: true }), 'confirm');
    assert.equal(sessionAction({ ...base, exists: true, fromCache: true }), 'wait');
    assert.equal(sessionAction({ ...base, exists: true, pending: true }), 'wait');
});

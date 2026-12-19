import test from 'node:test';
import assert from 'node:assert/strict';
import { nameKey, nameMatcher } from '../../src/modules/tele/names.js';

test('nameKey cleans case, spaces and tags', () => {
    assert.equal(nameKey('Namierah  Shah'), 'namierah shah');
    assert.equal(nameKey('Chetan Mishra(UN)'), 'chetan mishra');
});

test('TeleCRM spellings join the ERP person', () => {
    const m = nameMatcher(['Namierah  Shah', 'Harun shaikh', 'Chetan Mishra(UN)', 'Namierah Shah']);
    assert.equal(m('Namierah Shah'), 'Namierah  Shah');
    assert.equal(m('Harun Shaikh'), 'Harun shaikh');
    assert.equal(m('Chetan Mista'), 'Chetan Mishra(UN)');
    assert.equal(m('sakshi singh'), 'sakshi singh');
    assert.equal(m('Mansi Pawar'), 'Mansi Pawar');
});

test('a shared first name is not guessed', () => {
    const m = nameMatcher(['Chetan Mishra(UN)', 'Chetan Patil']);
    assert.equal(m('Chetan Mista'), 'Chetan Mista');
});

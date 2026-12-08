import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandFor, DEFAULT_SCALE, cleanScale } from '../../src/utils/scoreScale.js';
test('score bands', () => {
    const s = cleanScale(DEFAULT_SCALE);
    assert.equal(bandFor(s, 'UNSAT', 185).pct, 65);
    assert.equal(bandFor(s, 'UNSAT', 180).pct, 65);
    assert.equal(bandFor(s, 'UNSAT', 141).pct, 40);
    assert.equal(bandFor(s, 'IST', 79), null);
    assert.equal(bandFor(s, 'IST', ''), null);
});

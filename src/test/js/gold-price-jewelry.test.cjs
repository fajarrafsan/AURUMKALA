const assert = require('node:assert/strict');
const test = require('node:test');
const {
    estimateBuyback, readTargetPrice, checkTargets, targetCursor, readPublications
} = require('../../main/resources/static/js/gold-price-jewelry.js');

test('uses the exact buyback rate with decimal grams and rounds to a whole rupiah', () => {
    assert.equal(estimateBuyback(1_862_000, '2,5'), 4_655_000);
    assert.equal(estimateBuyback(1_522_000, '2.5'), 3_805_000);
    assert.equal(estimateBuyback(345, '.1'), 35);
    assert.equal(estimateBuyback(1_862_000, '0,025'), 46_550);
    for (const input of ['', '0', '-1', '1,000.5', '2 gram', '1e3', '9999999999999999999']) {
        assert.equal(estimateBuyback(1_862_000, input), null);
    }
    assert.equal(estimateBuyback(0, '10'), null);
    assert.equal(readTargetPrice('2.000.000'), 2_000_000);
    assert.equal(readTargetPrice('2000000'), 2_000_000);
    assert.equal(readTargetPrice('2,5'), null);
});

function publication(id, buybackPricePerGram) {
    return { id, publishedDate: '2026-12-11', prices: [{ karat: '22K', buybackPricePerGram }] };
}

test('replays a missed threshold, ignoring publications from before saving and future repeats', () => {
    const saved = [
        { karat: '22K', price: 2_000_000, afterId: 2, reached: null },
        { karat: '18K', price: 1_600_000, afterId: 1, reached: null }
    ];
    const items = [publication(2, 2_100_000), publication(3, 2_000_000), publication(4, 1_900_000)];
    const result = checkTargets(saved, items);
    assert.equal(result.reached.length, 1);
    assert.equal(result.reached[0].afterId, 3);
    assert.equal(result.reached[0].reached.price, 2_000_000);
    assert.equal(targetCursor(result.targets), 4);
    const next = checkTargets(result.targets, [publication(5, 2_150_000)]);
    assert.deepEqual(next.reached, []);
    assert.equal(targetCursor(next.targets), 5);
});

test('rejects invalid publication cursors or values before advancing the target', () => {
    assert.throws(() => readPublications({ items: [publication(5, 100)], hasMore: false }, 5));
    assert.throws(() => readPublications({ items: [publication(6, null)], hasMore: false }, 5));
    assert.throws(() => readPublications({ items: [], hasMore: true }, 5));
    assert.doesNotThrow(() => readPublications({ items: [publication(6, 100)], hasMore: false }, 5));
});

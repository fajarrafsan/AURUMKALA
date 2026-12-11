(function (globalScope) {
    'use strict';

    // Keep this module identical in the standalone mobile project.
    const POLL_INTERVAL = 60_000;
    const TARGET_STORAGE_KEY = 'aurumkala.jewelry.targets.v1';

    function estimateBuyback(pricePerGram, gramsText) {
        const grams = gramsText.trim();
        if (!positiveInteger(pricePerGram) || grams.length > 20 || !/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(grams)) {
            return null;
        }
        const [whole, fraction = ''] = grams.split(/[.,]/);
        const units = BigInt((whole || '0') + fraction);
        if (units === 0n) return null;
        const scale = 10n ** BigInt(fraction.length);
        const amount = (BigInt(pricePerGram) * units + scale / 2n) / scale;
        return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
    }

    function readTargetPrice(value) {
        const text = value.trim();
        if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(text)) return null;
        const amount = Number(text.replace(/\./g, ''));
        return positiveInteger(amount) ? amount : null;
    }

    function positiveInteger(value) {
        return Number.isSafeInteger(value) && value > 0;
    }

    const isKarat = value => typeof value === 'string' && /^\d{1,2}K\+?$/.test(value);
    const isPublishedDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

    function readTargets(raw) {
        if (!raw) return [];
        const targets = JSON.parse(raw);
        if (!Array.isArray(targets) || !targets.every(target =>
            isKarat(target?.karat) && positiveInteger(target.price) && positiveInteger(target.afterId)
            && (target.reached === null || (positiveInteger(target.reached?.price)
                && isPublishedDate(target.reached.publishedDate))))) {
            throw new Error('Target tersimpan belum dapat dibaca.');
        }
        return targets;
    }

    function targetCursor(targets) {
        return targets.reduce((afterId, target) => target.reached ? afterId : Math.min(afterId, target.afterId), Infinity);
    }

    function readPublications(page, afterId) {
        let previous = afterId;
        if (!Array.isArray(page?.items) || typeof page.hasMore !== 'boolean' || (page.hasMore && !page.items.length)) {
            throw new Error('Publikasi buyback belum dapat dibaca.');
        }
        for (const item of page.items) {
            if (!positiveInteger(item?.id) || item.id <= previous || !isPublishedDate(item.publishedDate)
                || !Array.isArray(item.prices) || !item.prices.length || !item.prices.every(rate =>
                    isKarat(rate?.karat) && positiveInteger(rate.buybackPricePerGram))) {
                throw new Error('Publikasi buyback belum dapat dibaca.');
            }
            previous = item.id;
        }
        return page;
    }

    function checkTargets(targets, items) {
        if (!items.length) return { targets, reached: [] };
        const reached = [];
        const lastId = items[items.length - 1].id;
        let updated = false;
        const next = targets.map(target => {
            if (target.reached || target.afterId >= lastId) return target;
            updated = true;
            for (const item of items) {
                if (item.id <= target.afterId) continue;
                const rate = item.prices.find(price => price.karat === target.karat);
                if (rate && rate.buybackPricePerGram >= target.price) {
                    const hit = {
                        ...target,
                        afterId: item.id,
                        reached: { price: rate.buybackPricePerGram, publishedDate: item.publishedDate }
                    };
                    reached.push(hit);
                    return hit;
                }
            }
            return { ...target, afterId: lastId };
        });
        return { targets: updated ? next : targets, reached };
    }

    const exported = {
        POLL_INTERVAL, TARGET_STORAGE_KEY, estimateBuyback, readTargetPrice, positiveInteger,
        readTargets, targetCursor, readPublications, checkTargets
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = exported;
    else globalScope.goldPriceJewelry = exported;
})(typeof globalThis !== 'undefined' ? globalThis : this);

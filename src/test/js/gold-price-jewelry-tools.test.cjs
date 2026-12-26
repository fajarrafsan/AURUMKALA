const assert = require('node:assert/strict');
const test = require('node:test');

globalThis.goldPriceJewelry = require('../../main/resources/static/js/gold-price-jewelry.js');
globalThis.officialGoldHelpers = {
    formatMoney: value => `Rp ${Number(value).toLocaleString('id-ID')}`,
    formatDate: value => value
};
require('../../main/resources/static/js/gold-price-jewelry-tools.js');

const STORAGE_KEY = globalThis.goldPriceJewelry.TARGET_STORAGE_KEY;
const settled = () => new Promise(resolve => setImmediate(resolve));

function element(document) {
    const listeners = {};
    return {
        value: '', textContent: '', hidden: false, disabled: false, dataset: {}, children: [],
        addEventListener: (type, listener) => { listeners[type] = listener; },
        emit: (type, event = { preventDefault() {} }) => listeners[type]?.(event),
        setAttribute(name, value) { this[name] = String(value); },
        removeAttribute(name) { delete this[name]; },
        append(...nodes) { this.children.push(...nodes); },
        replaceChildren(...nodes) { this.children = nodes; },
        querySelectorAll() { return this.children.map(row => row.children[1]); },
        focus() { document.activeElement = this; },
        scrollIntoView() {}
    };
}

/** Halaman tiruan secukupnya: elemen dibuat saat pertama diminta. */
function setup({ targets = [], hidden = false, Notification, respond } = {}) {
    const elements = {};
    const store = { [STORAGE_KEY]: JSON.stringify(targets) };
    const log = { toasts: [], requests: [], reloads: 0 };
    const document = { hidden, addEventListener() {}, createElement: () => element(document) };
    document.body = element(document);
    document.activeElement = document.body;
    const window = {
        Notification,
        Option: function Option(value) { this.value = value; },
        localStorage: { getItem: key => store[key] ?? null, setItem: (key, value) => { store[key] = value; } },
        addEventListener() {}, setInterval() {}, setTimeout() {}, clearTimeout() {}, focus() {}
    };
    const dashboard = {
        document,
        window,
        el: id => (elements[id] ||= element(document)),
        announce() {},
        showToast: message => log.toasts.push(message),
        loadJewelry: () => { log.reloads += 1; },
        requestJson: async url => {
            log.requests.push(url);
            return respond(url);
        }
    };
    const tools = globalThis.JewelryBuybackTools.attach(dashboard);
    return { tools, elements, document, log, saved: () => JSON.parse(store[STORAGE_KEY]) };
}

const latest = {
    snapshotId: 3,
    quote: { publishedDate: '2026-12-26', prices: [{ karat: '18K', buybackPricePerGram: 1_484_000 }, { karat: '22K', buybackPricePerGram: 1_815_000 }] }
};
const noPublications = () => ({ items: [], hasMore: false });
const target = { karat: '22K', price: 1_800_000, afterId: 3, reached: null };
const reachedPage = { items: [{ id: 4, publishedDate: '2026-12-27', prices: [{ karat: '22K', buybackPricePerGram: 1_820_000 }] }], hasMore: false };

test('weight field explains an ambiguous thousands separator instead of pricing one gram', () => {
    const { tools, elements } = setup({ respond: noPublications });
    tools.setQuote(latest);
    elements.jewelryCalculatorKarat.value = '22K';
    const type = value => {
        elements.jewelryWeight.value = value;
        elements.jewelryWeight.emit('input');
        return [elements.jewelryEstimate.textContent, elements.jewelryWeightError.hidden];
    };

    assert.deepEqual(type('2,5'), ['Rp 4.537.500', true]);
    assert.deepEqual(type('1.000'), ['—', false]);
    assert.match(elements.jewelryWeightError.textContent, /tanpa titik ribuan/);
    assert.deepEqual(type('0,'), ['—', true], 'angka yang belum selesai diketik bukan kesalahan');
    elements.jewelryWeight.emit('change');
    assert.equal(elements.jewelryWeightError.hidden, false, 'nol tetap ditolak setelah selesai');
    assert.deepEqual(type('dua'), ['—', false]);
});

test('an invalid target is marked beside its field and nothing is saved', async () => {
    const { tools, elements, document, log } = setup({ respond: noPublications });
    tools.setQuote(latest);
    elements.jewelryTargetPrice.value = '2,5';
    elements.jewelryTargetForm.emit('submit');
    await settled();

    assert.equal(elements.jewelryTargetError.hidden, false);
    assert.equal(elements.jewelryTargetPrice['aria-invalid'], 'true');
    assert.equal(document.activeElement, elements.jewelryTargetPrice);
    assert.deepEqual(log.requests, []);
});

test('targets are checked while the tab is hidden, and the alert states the publication date', async () => {
    const { log, saved } = setup({ targets: [target], hidden: true, respond: () => reachedPage });
    await settled();
    await settled();

    assert.equal(log.toasts.length, 1);
    assert.match(log.toasts[0], /Target buyback 22K tercapai · Rp 1\.820\.000\/gram, publikasi 2026-12-27/);
    assert.equal(saved()[0].reached.price, 1_820_000);
    assert.equal(log.reloads, 0, 'harga di layar dimuat ulang saat tab dibuka lagi');
});

test('a delayed check message disappears when another tab finishes the last target', async () => {
    let online = false;
    const { tools, elements } = setup({
        targets: [target],
        respond: () => {
            if (!online) throw new Error('offline');
            return noPublications();
        }
    });
    await settled();
    assert.match(elements.jewelryTargetStatus.textContent, /Pemeriksaan target tertunda/);

    online = true;
    tools.targets = [{ ...target, reached: { price: 1_820_000, publishedDate: '2026-12-27' } }];
    await tools.syncTargets();
    assert.equal(elements.jewelryTargetStatus.hidden, true);
});

test('a browser that rejects notifications after granting permission falls back to the page', async () => {
    class Notification {
        static permission = 'default';
        static async requestPermission() { Notification.permission = 'granted'; }
        constructor() { throw new TypeError('Illegal constructor'); }
    }
    const { tools, elements } = setup({ respond: noPublications, Notification });
    assert.equal(elements.jewelryNotificationButton.hidden, false);

    await tools.requestNotifications();

    assert.equal(elements.jewelryNotificationButton.hidden, true);
    assert.match(elements.jewelryNotificationStatus.textContent, /tidak mendukung notifikasi/);
});

test('tools stay hidden until there is a price or a saved target, and removing a target keeps keyboard focus', async () => {
    assert.equal(setup({ respond: noPublications }).elements.jewelryTools.hidden, true);

    const { tools, elements, document } = setup({
        targets: [target, { ...target, karat: '18K' }], respond: noPublications
    });
    assert.equal(elements.jewelryTools.hidden, false);
    tools.setQuote(latest);
    const removeButton = index => elements.jewelryTargetList.children[index].children[1];
    removeButton(1).focus();
    removeButton(1).emit('click');
    assert.equal(document.activeElement, removeButton(0));
    removeButton(0).emit('click');
    assert.equal(document.activeElement, elements.jewelryTargetPrice);
});

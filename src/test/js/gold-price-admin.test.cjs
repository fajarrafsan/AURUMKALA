const test = require('node:test');
const assert = require('node:assert/strict');

const {
    OfficialGoldDashboard,
    normalizeBrand,
    formatMoney,
    formatWeight,
    oneGram,
    retailPrice,
    buybackPrice,
    priceChange,
    niceScale,
    buildCsv
} = require('../../main/resources/static/js/official-gold-dashboard.js');

function antamQuote(overrides = {}) {
    return {
        brand: 'ANTAM',
        currency: 'IDR',
        purity: '999.9',
        sourceName: 'Logam Mulia Antam',
        sourceUrls: ['https://www.logammulia.com/id/harga-emas-hari-ini'],
        location: 'Butik Emas LM Jakarta',
        productSeries: 'Emas Batangan Antam',
        sellPublishedDate: '2026-09-06',
        buybackPublishedDate: '2026-09-06',
        taxLabel: 'Harga termasuk PPh 0,25%',
        buybackPricePerGram: 2010000,
        prices: [
            { weightGrams: 0.5, sellPrice: 1120000, sellPriceWithTax: 1122800, buybackPrice: null },
            { weightGrams: 1, sellPrice: 2140000, sellPriceWithTax: 2145350, buybackPrice: null }
        ],
        ...overrides
    };
}

function ubsQuote(overrides = {}) {
    return {
        brand: 'UBS',
        currency: 'IDR',
        purity: '999.9',
        sourceName: 'UBS Lifestyle',
        sourceUrls: ['https://ubslifestyle.com/harga-buyback-hari-ini/'],
        location: null,
        productSeries: 'UBS Gold',
        sellPublishedDate: '2026-09-06',
        buybackPublishedDate: '2026-09-06',
        taxLabel: null,
        buybackPricePerGram: null,
        prices: [
            { weightGrams: 0.5, sellPrice: 1100000, sellPriceWithTax: null, buybackPrice: 985000 },
            { weightGrams: 1, sellPrice: 2110000, sellPriceWithTax: null, buybackPrice: 1980000 }
        ],
        ...overrides
    };
}

function officialResponse(quote, overrides = {}) {
    return {
        quote,
        fetchedAt: '2026-09-06T02:15:00Z',
        cached: false,
        fallback: false,
        warning: null,
        ...overrides
    };
}

function ok(data) {
    return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data })
    };
}

function element(overrides = {}) {
    const classes = new Set();
    return {
        hidden: false,
        disabled: false,
        textContent: '',
        innerHTML: '',
        dataset: {},
        classList: {
            add: (...names) => names.forEach(name => classes.add(name)),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            contains: name => classes.has(name),
            toggle: (name, force) => force ? classes.add(name) : classes.delete(name)
        },
        setAttribute(name, value) { this[name] = String(value); },
        querySelector() { return null; },
        ...overrides
    };
}

function documentWith(elements = {}, selectors = {}) {
    return {
        body: element({ appendChild() {} }),
        getElementById: id => elements[id] || null,
        querySelector: selector => selectors[selector] || null,
        querySelectorAll: () => [],
        addEventListener() {},
        createElement: () => element({ remove() {} })
    };
}

test('formatter treats missing or invalid official values as unavailable, never Rp0', () => {
    assert.equal(formatMoney(null), 'Tidak dicantumkan');
    assert.equal(formatMoney(undefined), 'Tidak dicantumkan');
    assert.equal(formatMoney(''), 'Tidak dicantumkan');
    assert.equal(formatWeight('not-a-number'), 'Tidak dicantumkan');
    assert.match(formatMoney(2140000), /^Rp.*2\.140\.000$/);
    assert.equal(formatWeight(0.5), '0,5 gram');
    assert.equal(normalizeBrand('ubs'), 'UBS');
    assert.equal(normalizeBrand('unknown'), 'ANTAM');
});

test('1 gram selection uses Antam tax-inclusive retail and official per-gram buyback', () => {
    const quote = antamQuote();
    assert.equal(oneGram(quote).sellPrice, 2140000);
    assert.equal(retailPrice(quote), 2145350);
    assert.equal(buybackPrice(quote), 2010000);

    const withoutTax = antamQuote({
        prices: [{ weightGrams: 1, sellPrice: 2140000, sellPriceWithTax: null }]
    });
    assert.equal(retailPrice(withoutTax), 2140000);
});

test('1 gram selection uses UBS customer-buy and denomination buyback values', () => {
    const quote = ubsQuote();
    assert.equal(oneGram(quote).weightGrams, 1);
    assert.equal(retailPrice(quote), 2110000);
    assert.equal(buybackPrice(quote), 1980000);
});

test('CSV export keeps official brand-specific columns and safely quotes source text', () => {
    const antamCsv = buildCsv(officialResponse(antamQuote({ sourceName: 'Antam, Logam "Mulia"' })));
    assert.match(antamCsv, /"Sumber","Antam, Logam ""Mulia"""/);
    assert.match(antamCsv, /"Buyback per gram \(IDR\)","2010000"/);
    assert.match(antamCsv, /"Harga dasar \(IDR\)","Harga termasuk pajak \(IDR\)"/);
    assert.match(antamCsv, /"1","2140000","2145350"/);

    const ubsCsv = buildCsv(officialResponse(ubsQuote(), { fallback: true }));
    assert.match(ubsCsv, /"Status","Salinan terakhir"/);
    assert.match(ubsCsv, /"Harga beli pelanggan \(IDR\)","Buyback \(IDR\)"/);
    assert.doesNotMatch(ubsCsv, /Harga termasuk pajak/);
    assert.match(ubsCsv, /"1","2110000","1980000"/);
});

test('latest and history requests use the official read endpoints and same-origin credentials', async () => {
    const calls = [];
    const latest = officialResponse(antamQuote());
    const history = { content: [latest], page: 0, size: 10, totalPages: 1, totalElements: 1 };
    const dashboard = new OfficialGoldDashboard({
        document: null,
        window: null,
        fetch: async (url, options) => {
            calls.push({ url, options });
            return url.startsWith('/gold-price/latest') ? ok(latest) : ok(history);
        }
    });

    await dashboard.loadLatest('ANTAM', { render: false });
    await dashboard.loadHistory();

    assert.equal(calls[0].url, '/gold-price/latest?brand=ANTAM');
    assert.equal(calls[1].url, '/gold-price/history?brand=ANTAM&page=0&size=10');
    for (const call of calls) {
        assert.equal(call.options.credentials, 'same-origin');
        assert.equal(call.options.headers.Accept, 'application/json');
    }
});

test('admin refresh posts to the protected endpoint with AJAX and same-origin headers', async () => {
    const calls = [];
    const latest = officialResponse(ubsQuote());
    const history = { content: [latest], page: 0, size: 10, totalPages: 1, totalElements: 1 };
    const toasts = [];
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({}, {
            'meta[name="_csrf"]': { content: 'test-csrf-token' },
            'meta[name="_csrf_header"]': { content: 'X-CSRF-TOKEN' }
        }),
        window: null,
        fetch: async (url, options) => {
            calls.push({ url, options });
            return url.startsWith('/admin/api/gold-price/refresh') ? ok(latest) : ok(history);
        }
    });
    dashboard.selectedBrand = 'UBS';
    dashboard.showToast = (message, type = 'success') => toasts.push({ message, type });

    await dashboard.refreshSelected();

    assert.equal(calls[0].url, '/admin/api/gold-price/refresh?brand=UBS');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.credentials, 'same-origin');
    assert.equal(calls[0].options.headers.Accept, 'application/json');
    assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
    assert.equal(calls[0].options.headers['X-Requested-With'], 'XMLHttpRequest');
    assert.equal(calls[0].options.headers['X-CSRF-TOKEN'], 'test-csrf-token');
    assert.equal(calls[1].url, '/gold-price/history?brand=UBS&page=0&size=10');
    assert.deepEqual(toasts.at(-1), {
        message: 'Data resmi UBS berhasil disinkronkan.',
        type: 'success'
    });
});

test('fallback response is visibly marked and preserves the provider warning', () => {
    const notice = element({ hidden: true });
    const noticeText = element();
    const sourceStatus = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({
            dataNotice: notice,
            dataNoticeText: noticeText,
            sourceStatusANTAM: sourceStatus
        }),
        fetch: async () => { throw new Error('unused'); }
    });
    const fallback = officialResponse(antamQuote(), {
        fallback: true,
        warning: 'Sumber resmi belum dapat dihubungi; salinan terakhir ditampilkan.'
    });

    dashboard.renderNotice(fallback);
    dashboard.renderSourceStatus('ANTAM', fallback);

    assert.equal(notice.hidden, false);
    assert.equal(noticeText.textContent, fallback.warning);
    assert.equal(sourceStatus.dataset.state, 'fallback');
    assert.match(sourceStatus.innerHTML, /Salinan terakhir/);
    assert.doesNotMatch(sourceStatus.innerHTML, /Terhubung<\/span>$/);
});

test('failed refresh reports an error toast and restores the action state', async () => {
    const refreshLabel = element({ textContent: 'Sinkronkan data' });
    const refreshButton = element({ querySelector: selector => selector === 'span' ? refreshLabel : null });
    const toasts = [];
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ refreshButton }),
        fetch: async () => {
            throw new Error('Sumber resmi sedang tidak tersedia');
        }
    });
    dashboard.showToast = (message, type = 'success') => toasts.push({ message, type });

    await dashboard.refreshSelected();

    assert.deepEqual(toasts, [{ message: 'Sumber resmi sedang tidak tersedia', type: 'error' }]);
    assert.equal(refreshButton.disabled, false);
    assert.equal(refreshButton.classList.contains('refreshing'), false);
    assert.equal(refreshLabel.textContent, 'Sinkronkan data');
});

test('fallback refresh uses a warning status instead of claiming a fresh synchronization', async () => {
    const latest = officialResponse(antamQuote(), {
        fallback: true,
        warning: 'Sumber resmi belum dapat dihubungi.'
    });
    const history = { content: [latest], page: 0, size: 10, totalPages: 1, totalElements: 1 };
    const toasts = [];
    const announcements = [];
    const dashboard = new OfficialGoldDashboard({
        document: null,
        window: null,
        fetch: async url => url.startsWith('/admin/api/gold-price/refresh') ? ok(latest) : ok(history)
    });
    dashboard.showToast = (message, type = 'success') => toasts.push({ message, type });
    dashboard.announce = message => announcements.push(message);

    await dashboard.refreshSelected();

    assert.deepEqual(toasts, [{
        message: 'Sumber Antam belum dapat dihubungi. Salinan terakhir tetap ditampilkan.',
        type: 'warning'
    }]);
    assert.match(announcements.at(-1), /belum menghasilkan data baru/i);
});

test('mobile navigation keeps hidden regions inert and restores focus when it closes', () => {
    let mediaListener;
    let toggleFocused = 0;
    let firstLinkFocused = 0;
    const firstLink = element({ focus: () => { firstLinkFocused += 1; } });
    const sidebar = element({ inert: false, querySelector: () => firstLink });
    const main = element({ inert: false });
    const toggle = element({ focus: () => { toggleFocused += 1; } });
    const document = documentWith({ sidebar, mainContent: main, menuToggle: toggle });
    const mediaQuery = {
        matches: true,
        addEventListener: (event, listener) => {
            assert.equal(event, 'change');
            mediaListener = listener;
        }
    };
    const dashboard = new OfficialGoldDashboard({
        document,
        window: {
            matchMedia: query => {
                assert.equal(query, '(max-width: 1024px)');
                return mediaQuery;
            },
            setTimeout: callback => callback()
        },
        fetch: async () => { throw new Error('unused'); }
    });

    dashboard.setupResponsiveNavigation();
    assert.equal(sidebar.inert, true);
    assert.equal(main.inert, false);

    dashboard.setMenuOpen(true);
    assert.equal(document.body.classList.contains('menu-open'), true);
    assert.equal(sidebar.inert, false);
    assert.equal(main.inert, true);
    assert.equal(toggle['aria-expanded'], 'true');
    assert.equal(toggle['aria-label'], 'Tutup menu');
    assert.equal(firstLinkFocused, 1);

    dashboard.setMenuOpen(false, true);
    assert.equal(sidebar.inert, true);
    assert.equal(main.inert, false);
    assert.equal(toggleFocused, 1);

    dashboard.setMenuOpen(true);
    assert.equal(toggle['aria-label'], 'Tutup menu');
    mediaQuery.matches = false;
    mediaListener();
    assert.equal(sidebar.inert, false);
    assert.equal(main.inert, false);
    assert.equal(toggle['aria-expanded'], 'false');
    assert.equal(toggle['aria-label'], 'Buka menu');
});

test('history loading clears the previous brand chart and total before requesting new data', () => {
    const chart = element();
    const grid = element({ innerHTML: '<line></line>' });
    const area = element({ d: 'old area' });
    const line = element({ d: 'old line' });
    const points = element({ innerHTML: '<circle></circle>' });
    const range = element({ textContent: 'Rp2 jt – Rp3 jt' });
    const description = element({ textContent: 'Riwayat Antam' });
    const total = element({ textContent: '20 data' });
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({
            chartShell: chart,
            chartGrid: grid,
            chartArea: area,
            chartLine: line,
            chartPoints: points,
            chartRange: range,
            trendChartDescription: description,
            historyTotal: total,
            historyBody: element(),
            previousHistoryButton: element(),
            nextHistoryButton: element()
        }),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.selectedBrand = 'UBS';

    dashboard.setHistoryLoading();

    assert.equal(chart['aria-busy'], 'true');
    assert.equal(grid.innerHTML, '');
    assert.equal(area.d, '');
    assert.equal(line.d, '');
    assert.equal(points.innerHTML, '');
    assert.equal(range.textContent, 'Memuat…');
    assert.equal(description.textContent, 'Memuat riwayat UBS.');
    assert.equal(total.textContent, '— data');
});

test('comparison marks retained values as problematic after a source request fails', () => {
    const comparison = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ comparisonGrid: comparison }),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.latestByBrand.ANTAM = officialResponse(antamQuote());
    dashboard.sourceErrors.ANTAM = 'Sumber belum dapat diperiksa';

    dashboard.renderComparison();

    assert.match(comparison.innerHTML, /Bermasalah/);
    assert.match(comparison.innerHTML, /Pembaruan terakhir gagal diperiksa/);
    assert.doesNotMatch(comparison.innerHTML, /Harga jual/);
});

test('aggregate source indicator follows available, fallback, and error states', () => {
    const aggregate = element();
    const title = element();
    const text = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({
            sidebarSourceStatus: aggregate,
            sidebarSourceStatusTitle: title,
            sidebarSourceStatusText: text,
            sourceStatusANTAM: element(),
            sourceStatusUBS: element()
        }),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.latestByBrand.ANTAM = officialResponse(antamQuote());
    dashboard.latestByBrand.UBS = officialResponse(ubsQuote());
    dashboard.renderSourceStatus('ANTAM', dashboard.latestByBrand.ANTAM);
    dashboard.renderSourceStatus('UBS', dashboard.latestByBrand.UBS);
    assert.equal(aggregate.dataset.state, 'available');

    dashboard.latestByBrand.UBS = officialResponse(ubsQuote(), { fallback: true });
    dashboard.renderSourceStatus('UBS', dashboard.latestByBrand.UBS);
    assert.equal(aggregate.dataset.state, 'fallback');
    assert.match(text.textContent, /UBS/);

    dashboard.renderSourceError('ANTAM', 'Sumber Antam gagal');
    assert.equal(aggregate.dataset.state, 'error');
    assert.match(text.textContent, /Antam/);
});

test('history rows use customer-buy wording and distinguish saved data from fallback', () => {
    const dashboard = new OfficialGoldDashboard({ document: null, fetch: async () => { throw new Error('unused'); } });
    const savedRow = dashboard.historyRow(officialResponse(ubsQuote(), { cached: true }));
    const fallbackRow = dashboard.historyRow(officialResponse(ubsQuote(), { fallback: true }));

    assert.match(savedRow, /data-label="Harga beli pelanggan 1 g"/);
    assert.match(savedRow, />Tersimpan<\/span>/);
    assert.doesNotMatch(savedRow, />Cache<\/span>/);
    assert.match(fallbackRow, />Salinan terakhir<\/span>/);
});

test('pagination exposes the current page and disables controls at each boundary', () => {
    const pagination = element({ hidden: true });
    const previous = element();
    const next = element();
    const label = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({
            historyPagination: pagination,
            previousHistoryButton: previous,
            nextHistoryButton: next,
            historyPageLabel: label
        }),
        fetch: async () => { throw new Error('unused'); }
    });

    dashboard.renderPagination(0, 3, 25);
    assert.equal(pagination.hidden, false);
    assert.equal(previous.disabled, true);
    assert.equal(next.disabled, false);
    assert.equal(label.textContent, 'Halaman 1 dari 3');

    dashboard.renderPagination(2, 3, 25);
    assert.equal(previous.disabled, false);
    assert.equal(next.disabled, true);
    assert.equal(label.textContent, 'Halaman 3 dari 3');
});

test('a late response from a previous brand selection cannot replace the visible quote', async () => {
    let resolveResponse;
    const responsePromise = new Promise(resolve => { resolveResponse = resolve; });
    const dashboard = new OfficialGoldDashboard({
        document: null,
        window: null,
        fetch: async () => responsePromise
    });
    let visibleRenderCount = 0;
    dashboard.renderLatest = () => { visibleRenderCount += 1; };
    dashboard.selectionVersion = 4;

    const pending = dashboard.loadLatest('ANTAM', { render: true, version: 4 });
    dashboard.selectedBrand = 'UBS';
    dashboard.selectionVersion = 5;
    resolveResponse(ok(officialResponse(antamQuote())));
    await pending;

    assert.equal(visibleRenderCount, 0);
    assert.equal(dashboard.latestByBrand.ANTAM.quote.brand, 'ANTAM');
});

test('price change compares with the latest earlier publication, not a same-day fetch', () => {
    const at = (date, price) => officialResponse(ubsQuote({
        sellPublishedDate: date,
        prices: [{ weightGrams: 1, sellPrice: price, buybackPrice: null }]
    }));
    const current = at('2026-09-06', 2100000);
    const history = [current, at('2026-09-06', 2090000), at('2026-09-05', 2000000), at('2026-09-04', 1900000)];

    assert.deepEqual(priceChange(current.quote, history), { amount: 100000, percent: 5, since: '2026-09-05' });
    assert.equal(priceChange(current.quote, [current]), null);
});

test('chart scale uses round ticks that contain the data, including a flat series', () => {
    assert.deepEqual(niceScale(2546000, 2646500).ticks, [2500000, 2550000, 2600000, 2650000]);
    const flat = niceScale(2600000, 2600000);
    assert.ok(flat.min < flat.max && flat.min <= 2600000 && flat.max >= 2600000);
});

test('moving between history pages keeps the trend, and a single record explains the empty chart', async () => {
    const empty = element();
    const line = element({ d: 'current line' });
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ chartEmpty: empty, chartLine: line }),
        window: null,
        fetch: async () => ok({ content: [officialResponse(antamQuote())], page: 0, size: 90, totalPages: 1, totalElements: 1 })
    });

    dashboard.setHistoryLoading({ keepTrend: true });
    assert.equal(line.d, 'current line');

    await dashboard.loadTrend();
    assert.equal(line.d, '');
    assert.equal(empty.hidden, false);
    assert.match(empty.textContent, /Baru ada satu data tersimpan/);
});

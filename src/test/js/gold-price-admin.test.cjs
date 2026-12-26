const test = require('node:test');
const assert = require('node:assert/strict');
const { crc32 } = require('node:zlib');

const {
    OfficialGoldDashboard,
    normalizeBrand,
    formatMoney,
    formatWeight,
    oneGram,
    retailPrice,
    buybackPrice,
    priceChange,
    publicationRuns,
    niceScale,
    buildCsv,
    buildExcel,
    statusText
} = require('../../main/resources/static/js/official-gold-dashboard.js');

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

function galeri24Quote(overrides = {}) {
    return ubsQuote({
        brand: 'ANTAM_GALERI24',
        purity: null,
        sourceName: 'Galeri 24 (Pegadaian)',
        sellPublishedDate: '2026-12-08',
        prices: [{ weightGrams: 1, sellPrice: 2563000, sellPriceWithTax: null, buybackPrice: 2238000 }],
        ...overrides
    });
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
        querySelectorAll() { return []; },
        contains() { return false; },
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
    assert.equal(normalizeBrand('unknown'), 'ANTAM_GALERI24');
    assert.equal(normalizeBrand('ANTAM'), 'ANTAM_GALERI24');
});

test('1 gram selection uses UBS customer-buy and denomination buyback values', () => {
    const quote = ubsQuote();
    assert.equal(oneGram(quote).weightGrams, 1);
    assert.equal(retailPrice(quote), 2110000);
    assert.equal(buybackPrice(quote), 1980000);
});

test('CSV opens as separate columns with Indonesian regional settings', () => {
    const csv = buildCsv(officialResponse(ubsQuote()));
    const lines = csv.split('\r\n');
    assert.equal(lines[0], 'Harga emas UBS');
    assert.match(lines[1], /^Publikasi 6 Sep 2026\. Diambil 6 Sep 2026, 09\.15 WIB\.$/);
    assert.match(lines[2], /UBS Lifestyle, https:\/\/ubslifestyle\.com/);
    assert.equal(lines[5], 'Gram;Harga beli;Buyback;Selisih;Per gram');
    assert.equal(lines[6], '0,5;1100000;985000;115000;2200000');
    assert.equal(lines[7], '1;2110000;1980000;130000;2110000');
    assert.doesNotMatch(csv, /Salinan terakhir/);
});

test('CSV marks fallback data, leaves missing prices empty, and quotes separators in source text', () => {
    const csv = buildCsv(officialResponse(galeri24Quote({
        sourceName: 'Galeri 24; "Pegadaian"',
        prices: [{ weightGrams: 1, sellPrice: 2563000, buybackPrice: null }]
    }), { fallback: true }));
    assert.match(csv, /^Harga emas Antam di Galeri 24\r\n/);
    assert.match(csv, /bukan harga dari Antam/);
    assert.match(csv, /"Sumber: Galeri 24; ""Pegadaian"", https:[^"]+"/);
    assert.match(csv, /Salinan terakhir, bukan pembaruan harga/);
    assert.match(csv, /\r\n1;2563000;;;2563000\r\n$/);
});

/** Membaca arsip ZIP tanpa kompresi lewat direktori pusatnya, sekaligus memeriksa ukuran dan CRC. */
function unzip(bytes) {
    const buffer = Buffer.from(bytes);
    const end = buffer.length - 22;
    assert.equal(buffer.readUInt32LE(end), 0x06054b50);
    const files = {};
    let entry = buffer.readUInt32LE(end + 16);
    for (let index = 0; index < buffer.readUInt16LE(end + 10); index += 1) {
        assert.equal(buffer.readUInt32LE(entry), 0x02014b50);
        const size = buffer.readUInt32LE(entry + 24);
        const nameLength = buffer.readUInt16LE(entry + 28);
        const start = buffer.readUInt32LE(entry + 42);
        assert.equal(buffer.readUInt32LE(start), 0x04034b50);
        const data = buffer.subarray(start + 30 + nameLength, start + 30 + nameLength + size);
        assert.equal(buffer.readUInt32LE(entry + 16), crc32(data));
        files[buffer.toString('utf8', entry + 46, entry + 46 + nameLength)] = data.toString('utf8');
        entry += 46 + nameLength;
    }
    assert.equal(entry, end);
    return files;
}

test('Excel export stores real numbers, formulas, and a link to the source', () => {
    const files = unzip(buildExcel(officialResponse(galeri24Quote({ productSeries: 'Antam <1 & 2>\u0001' }))));
    const sheet = files['xl/worksheets/sheet1.xml'];
    assert.match(files['xl/workbook.xml'], /<sheet name="Antam di Galeri 24"/);
    assert.match(sheet, /Harga emas Antam di Galeri 24/);
    assert.match(sheet, /<c r="A5" s="\d+"><v>1<\/v><\/c><c r="B5" s="\d+"><v>2563000<\/v><\/c><c r="C5" s="\d+"><v>2238000<\/v><\/c>/);
    assert.match(sheet, /<f>B5-C5<\/f><v>325000<\/v>/);
    assert.match(sheet, /<f>B5\/A5<\/f><v>2563000<\/v>/);
    assert.match(sheet, /Antam &lt;1 &amp; 2&gt;</);
    assert.match(files['xl/worksheets/_rels/sheet1.xml.rels'], /Target="https:\/\/ubslifestyle\.com[^"]*" TargetMode="External"/);
    assert.doesNotMatch(sheet, /Salinan terakhir/);
});

test('Excel export marks fallback data and shows a dash instead of inventing a missing price', () => {
    const sheet = unzip(buildExcel(officialResponse(galeri24Quote({
        sourceUrls: ['javascript:alert(1)'],
        prices: [{ weightGrams: 1, sellPrice: 2563000, buybackPrice: null }]
    }), { fallback: true })))['xl/worksheets/sheet1.xml'];
    assert.match(sheet, /Salinan terakhir, bukan pembaruan harga/);
    assert.equal(sheet.match(/>—</g).length, 2);
    assert.doesNotMatch(sheet, /<f>B\d+-C\d+<\/f>|<hyperlink|javascript/);
    assert.equal(buildExcel(null), null);
});

test('latest and history requests use the official read endpoints and same-origin credentials', async () => {
    const calls = [];
    const latest = officialResponse(galeri24Quote());
    const history = { content: [latest], page: 0, size: 10, totalPages: 1, totalElements: 1 };
    const dashboard = new OfficialGoldDashboard({
        document: null,
        window: null,
        fetch: async (url, options) => {
            calls.push({ url, options });
            return url.startsWith('/gold-price/latest') ? ok(latest) : ok(history);
        }
    });

    await dashboard.loadLatest('ANTAM_GALERI24', { render: false });
    await dashboard.loadHistory();

    assert.equal(calls[0].url, '/gold-price/latest?brand=ANTAM_GALERI24');
    assert.equal(calls[1].url, '/gold-price/history?brand=ANTAM_GALERI24&page=0&size=10');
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
        message: 'Harga UBS berhasil diperbarui.',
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
            sourceStatusANTAM_GALERI24: sourceStatus
        }),
        fetch: async () => { throw new Error('unused'); }
    });
    const fallback = officialResponse(galeri24Quote(), {
        fallback: true,
        warning: 'Sumber resmi belum dapat dihubungi; salinan terakhir ditampilkan.'
    });

    dashboard.renderNotice(fallback);
    dashboard.renderSourceStatus('ANTAM_GALERI24', fallback);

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
    assert.equal(refreshButton['aria-disabled'], 'false');
    assert.equal(refreshButton.classList.contains('refreshing'), false);
    assert.equal(refreshLabel.textContent, 'Sinkronkan data');
});

test('fallback refresh uses a warning status instead of claiming a fresh synchronization', async () => {
    const latest = officialResponse(galeri24Quote(), {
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
        message: 'Sumber Antam di Galeri 24 belum dapat dihubungi. Salinan terakhir tetap ditampilkan.',
        type: 'warning'
    }]);
    assert.deepEqual(announcements, [], 'toast sudah dibacakan pembaca layar, jadi tidak diumumkan dua kali');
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
    dashboard.latestByBrand.ANTAM_GALERI24 = officialResponse(galeri24Quote());
    dashboard.sourceErrors.ANTAM_GALERI24 = 'Sumber belum dapat diperiksa';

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
            sourceSummary: aggregate,
            sourceSummaryTitle: title,
            sourceSummaryText: text,
            sourceStatusANTAM_GALERI24: element(),
            sourceStatusUBS: element()
        }),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.latestByBrand.UBS = officialResponse(ubsQuote());
    dashboard.renderSourceStatus('UBS', dashboard.latestByBrand.UBS);
    assert.equal(aggregate.dataset.state, 'loading');
    dashboard.latestByBrand.ANTAM_GALERI24 = officialResponse(galeri24Quote());
    dashboard.renderSourceStatus('ANTAM_GALERI24', dashboard.latestByBrand.ANTAM_GALERI24);
    assert.equal(aggregate.dataset.state, 'available');

    dashboard.latestByBrand.UBS = officialResponse(ubsQuote(), { fallback: true });
    dashboard.renderSourceStatus('UBS', dashboard.latestByBrand.UBS);
    assert.equal(aggregate.dataset.state, 'fallback');
    assert.match(text.textContent, /UBS/);

    dashboard.renderSourceError('ANTAM_GALERI24', 'Sumber gagal');
    assert.equal(aggregate.dataset.state, 'error');
    assert.match(text.textContent, /Galeri 24/);
});

function fetched(quote, fetchedAt) {
    return officialResponse(quote, { fetchedAt, cached: true });
}

function published(date, price, buyback = 1980000) {
    return ubsQuote({
        sellPublishedDate: date,
        buybackPublishedDate: date,
        prices: [{ weightGrams: 1, sellPrice: price, sellPriceWithTax: null, buybackPrice: buyback }]
    });
}

test('history groups repeated fetches of one publication and compares it with the one before', () => {
    const items = [
        fetched(published('2026-12-26', 2276900), '2026-12-26T06:47:00Z'),
        fetched(published('2026-12-26', 2276900), '2026-12-26T06:05:00Z'),
        fetched(published('2026-12-12', 2340400), '2026-12-12T05:48:00Z')
    ];
    const runs = publicationRuns(items, quote => quote.sellPublishedDate);
    assert.deepEqual(runs.map(run => run.count), [2, 1]);
    assert.equal(runs[0].firstFetchedAt, '2026-12-26T06:05:00Z');
    assert.equal(runs[0].lastFetchedAt, '2026-12-26T06:47:00Z');

    const body = element();
    const more = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ publicationBody: body, morePublicationsButton: more }),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.selectedBrand = 'UBS';
    dashboard.renderTrend(items);
    assert.equal(body.innerHTML.match(/data-label="Publikasi"/g).length, 2);
    assert.match(body.innerHTML, /data-direction="down">Turun Rp\s63\.500</);
    assert.match(body.innerHTML, /terakhir dari 2 pengambilan/);
    assert.equal(more.hidden, true);
});

test('a price that returns to an earlier value is a new publication, not merged with the old one', () => {
    const items = [published('2026-12-03', 100), published('2026-12-02', 200), published('2026-12-01', 100)]
        .map(quote => fetched(quote, `${quote.sellPublishedDate}T03:00:00Z`));
    assert.equal(publicationRuns(items, quote => String(retailPrice(quote))).length, 3);
});

test('older publications stay behind a button until asked for', () => {
    const body = element();
    const more = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ publicationBody: body, morePublicationsButton: more }),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.renderTrend(Array.from({ length: 13 }, (_, index) =>
        fetched(published(`2026-12-${String(25 - index).padStart(2, '0')}`, 2300000 + index), '2026-12-25T03:00:00Z')));
    assert.equal(body.innerHTML.match(/data-label="Publikasi"/g).length, 10);
    assert.equal(more.hidden, false);
    assert.match(more.textContent, /3 publikasi/);

    dashboard.expandPublications();
    assert.equal(body.innerHTML.match(/data-label="Publikasi"/g).length, 13);
    assert.equal(more.hidden, true);
});

test('chart draws one point per publication, labels publication dates, and dashes a long gap', () => {
    const elements = Object.fromEntries(['chartGrid', 'chartArea', 'chartLine', 'chartGapLine', 'chartDots', 'chartNote',
        'chartRange', 'chartEmpty', 'chartPoints', 'chartTooltip', 'chartTooltipValue', 'chartTooltipLabel', 'chartTooltipMeta']
        .map(id => [id, element({ style: {} })]));
    elements.chartPlot = element({ clientWidth: 600, clientHeight: 300 });
    const dashboard = new OfficialGoldDashboard({
        document: documentWith(elements),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.renderChart([
        fetched(published('2026-12-26', 2276900), '2026-12-26T06:47:00Z'),
        fetched(published('2026-12-26', 2276900), '2026-12-26T06:05:00Z'),
        // Diambil dini hari 12 Des untuk publikasi 11 Des: label harus memakai tanggal publikasi.
        fetched(published('2026-12-11', 2310000), '2026-12-11T19:00:00Z'),
        fetched(published('2026-12-10', 2340000), '2026-12-10T05:00:00Z')
    ]);

    assert.equal(dashboard.chartModel.points.length, 3);
    assert.equal(elements.chartDots.innerHTML.match(/<circle/g).length, 3);
    assert.equal(elements.chartLine.d.match(/L/g).length, 1);
    assert.equal(elements.chartGapLine.d.match(/L/g).length, 1);
    assert.equal(elements.chartNote.hidden, false);
    assert.match(elements.chartGrid.innerHTML, />11 Des</);
    assert.match(elements.chartGrid.innerHTML, />14 hari/);
    assert.match(elements.chartRange.textContent, /^3 publikasi terakhir/);

    dashboard.showChartPoint(1);
    assert.equal(elements.chartTooltipLabel.textContent, 'Publikasi 11 Des 2026');
    assert.match(elements.chartTooltipMeta.textContent, /^diambil 12 Des 2026, 02\.00 WIB/);
});

test('a lost connection is explained in Indonesian instead of the browser message', async () => {
    const dashboard = new OfficialGoldDashboard({
        document: null,
        window: null,
        fetch: async () => { throw new TypeError('Failed to fetch'); }
    });
    await assert.rejects(dashboard.requestJson('/gold-price/latest'), /Server belum dapat dihubungi/);
});

test('comparison leaves the waiting state when the second source fails after the first', async () => {
    const comparison = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ comparisonGrid: comparison }),
        window: null,
        fetch: async url => {
            if (url.includes('UBS')) return ok(officialResponse(ubsQuote()));
            throw new Error('Galeri 24 belum dapat dihubungi');
        }
    });
    await dashboard.loadLatest('UBS', { render: false });
    assert.match(comparison.innerHTML, /Menunggu harga Antam di Galeri 24/);

    await assert.rejects(dashboard.loadLatest('ANTAM_GALERI24', { render: true }));
    assert.equal(comparison['aria-busy'], 'false');
    assert.doesNotMatch(comparison.innerHTML, /Menunggu/);
    assert.match(comparison.innerHTML, /Galeri 24 belum dapat dihubungi/);
});

test('an expired admin session asks to log in and does not blame the price source', async () => {
    const elements = { dataNotice: element({ hidden: true }), dataNoticeText: element(), dataNoticeLogin: element({ hidden: true }), sourceStatusUBS: element() };
    const toasts = [];
    const dashboard = new OfficialGoldDashboard({
        document: documentWith(elements),
        window: null,
        fetch: async () => ({ ok: false, status: 403, json: async () => ({ success: false, message: 'Akses admin diperlukan.' }) })
    });
    dashboard.selectedBrand = 'UBS';
    dashboard.showToast = message => toasts.push(message);
    await dashboard.refreshSelected();

    assert.equal(dashboard.sourceErrors.UBS, null);
    assert.equal(elements.dataNotice.hidden, false);
    assert.match(elements.dataNoticeText.textContent, /Sesi admin berakhir/);
    assert.equal(elements.dataNoticeLogin.hidden, false);
    assert.deepEqual(toasts, []);

    dashboard.renderNotice(officialResponse(ubsQuote()));
    assert.equal(elements.dataNotice.hidden, true);
    assert.equal(elements.dataNoticeLogin.hidden, true);
});

test('history offers a retry when only the trend fails, until the trend loads', async () => {
    const elements = { historyError: element({ hidden: true }), historyErrorText: element(), publicationBody: element(), historyBody: element() };
    let failTrend = true;
    const dashboard = new OfficialGoldDashboard({
        document: documentWith(elements),
        window: null,
        fetch: async url => {
            if (url.includes('size=90') && failTrend) throw new Error('Riwayat sedang tidak tersedia');
            return ok({ content: [officialResponse(galeri24Quote())], page: 0, totalPages: 1, totalElements: 1 });
        }
    });
    await dashboard.loadTrend();
    await dashboard.loadHistory();
    assert.equal(elements.historyError.hidden, false, 'log yang berhasil tidak menyembunyikan galat grafik');
    assert.equal(elements.historyErrorText.textContent, 'Riwayat sedang tidak tersedia');

    failTrend = false;
    await dashboard.loadTrend();
    assert.equal(elements.historyError.hidden, true);
});

test('coming back to the page keeps the history on screen when nothing new was published', async () => {
    let writes = 0;
    const body = element();
    let html = '';
    Object.defineProperty(body, 'innerHTML', { get: () => html, set: value => { html = value; writes += 1; } });
    const items = [fetched(published('2026-12-12', 2340400), '2026-12-12T05:48:00Z')];
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ publicationBody: body }),
        window: null,
        fetch: async url => url.startsWith('/gold-price/latest')
            ? ok(officialResponse(url.includes('UBS') ? ubsQuote() : galeri24Quote()))
            : ok({ content: items, page: 0, totalPages: 1, totalElements: 1 })
    });
    await dashboard.loadSelection();
    const afterFirstLoad = writes;
    await dashboard.loadSelection();
    assert.equal(writes, afterFirstLoad);
});

test('the other source card still gets its price change when its trend was interrupted', async () => {
    const calls = [];
    const dashboard = new OfficialGoldDashboard({
        document: null,
        window: null,
        fetch: async url => { calls.push(url); return ok({ content: [] }); }
    });
    dashboard.latestByBrand.UBS = officialResponse(ubsQuote());
    dashboard.receivedAt.UBS = Date.now();
    await dashboard.loadInBackground('UBS');
    assert.deepEqual(calls, ['/gold-price/history?brand=UBS&page=0&size=90']);
});

test('a source that never loaded stops looking like it is still loading', () => {
    const elements = { sourceStatusUBS: element(), tabFactsUBS: element({ innerHTML: '<span class="skeleton"></span>' }), tabChangeUBS: element() };
    const dashboard = new OfficialGoldDashboard({
        document: documentWith(elements),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.renderSourceError('UBS', 'Sumber gagal');
    dashboard.renderPriceChange('UBS');
    assert.equal(elements.tabFactsUBS.innerHTML, '');
    assert.equal(elements.tabChangeUBS.textContent, 'Harga belum dapat dimuat.');
});

test('a refresh that finishes after switching brands still updates the refreshed source card', async () => {
    const elements = { tabPriceUBS: element(), tabFactsUBS: element(), sourceStatusUBS: element(), denominationBody: element() };
    let finishRefresh;
    const dashboard = new OfficialGoldDashboard({
        document: documentWith(elements),
        window: null,
        fetch: url => url.startsWith('/admin/api/gold-price/refresh')
            ? new Promise(resolve => { finishRefresh = resolve; })
            : Promise.resolve(ok({ content: [] }))
    });
    dashboard.selectedBrand = 'UBS';
    dashboard.showToast = () => {};
    const refreshing = dashboard.refreshSelected();
    dashboard.selectedBrand = 'ANTAM_GALERI24';
    finishRefresh(ok(officialResponse(ubsQuote())));
    await refreshing;

    assert.match(elements.tabPriceUBS.textContent, /2\.110\.000/);
    assert.match(elements.tabFactsUBS.innerHTML, /1\.980\.000/);
    assert.equal(elements.denominationBody.innerHTML, '', 'tabel sumber yang sedang dibuka tidak tertimpa');
});

test('data of the other source is requested again only after the server cache has expired', async () => {
    const calls = [];
    const dashboard = new OfficialGoldDashboard({
        document: null,
        window: null,
        fetch: async url => {
            calls.push(url);
            return url.startsWith('/gold-price/latest') ? ok(officialResponse(ubsQuote())) : ok({ content: [] });
        }
    });
    await dashboard.loadInBackground('UBS');
    const afterFirstLoad = calls.length;
    await dashboard.loadInBackground('UBS');
    assert.equal(calls.length, afterFirstLoad);

    dashboard.receivedAt.UBS -= 16 * 60 * 1000;
    await dashboard.loadInBackground('UBS');
    assert.ok(calls.length > afterFirstLoad);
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

    const pending = dashboard.loadLatest('ANTAM_GALERI24', { render: true, version: 4 });
    dashboard.selectedBrand = 'UBS';
    dashboard.selectionVersion = 5;
    resolveResponse(ok(officialResponse(galeri24Quote())));
    await pending;

    assert.equal(visibleRenderCount, 0);
    assert.equal(dashboard.latestByBrand.ANTAM_GALERI24.quote.brand, 'ANTAM_GALERI24');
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
        fetch: async () => ok({ content: [officialResponse(galeri24Quote())], page: 0, size: 90, totalPages: 1, totalElements: 1 })
    });

    dashboard.setHistoryLoading({ keepTrend: true });
    assert.equal(line.d, 'current line');

    await dashboard.loadTrend();
    assert.equal(line.d, '');
    assert.equal(empty.hidden, false);
    assert.match(empty.textContent, /Baru ada satu data tersimpan/);
});

test('comparison names the cheaper brand only when both prices share a publication date', () => {
    const comparison = element();
    const dashboard = new OfficialGoldDashboard({
        document: documentWith({ comparisonGrid: comparison }),
        fetch: async () => { throw new Error('unused'); }
    });
    dashboard.latestByBrand.ANTAM_GALERI24 = officialResponse(galeri24Quote());
    dashboard.latestByBrand.UBS = officialResponse(ubsQuote({ sellPublishedDate: '2026-12-08' }));
    dashboard.renderComparison();
    assert.match(comparison.innerHTML, /Harga beli UBS lebih rendah/);
    assert.match(comparison.innerHTML, /Harga Antam adalah harga toko Galeri 24/);

    dashboard.latestByBrand.UBS = officialResponse(ubsQuote({ sellPublishedDate: '2026-12-07' }));
    dashboard.renderComparison();
    assert.doesNotMatch(comparison.innerHTML, /lebih rendah/);
    assert.match(comparison.innerHTML, /Tanggal publikasi kedua sumber berbeda/);

    dashboard.latestByBrand.ANTAM_GALERI24 = officialResponse(galeri24Quote({ sellPublishedDate: null }));
    dashboard.latestByBrand.UBS = officialResponse(ubsQuote({ sellPublishedDate: null }));
    dashboard.renderComparison();
    assert.doesNotMatch(comparison.innerHTML, /lebih rendah/);
    assert.match(comparison.innerHTML, /membutuhkan tanggal publikasi/);
});

test('Galeri 24 uses the published shop price and buyback', () => {
    const quote = galeri24Quote();
    assert.equal(normalizeBrand('antam_galeri24'), 'ANTAM_GALERI24');
    assert.equal(retailPrice(quote), 2563000);
    assert.equal(buybackPrice(quote), 2238000);
});

test('status text separates live, cached, and fallback data', () => {
    assert.equal(statusText(officialResponse(galeri24Quote())), 'Terhubung');
    assert.equal(statusText(officialResponse(galeri24Quote(), { cached: true })), 'Cache aktif');
    assert.equal(statusText(officialResponse(galeri24Quote(), { cached: true, fallback: true })), 'Salinan terakhir');
});

test('source details skip what the publisher does not state instead of showing the currency as purity', () => {
    const list = element();
    const links = element();
    const dashboard = new OfficialGoldDashboard({ document: documentWith({ sourceMetadata: list, sourceLinks: links }) });
    dashboard.renderMetadata(officialResponse(galeri24Quote({ productSeries: 'Emas batangan Antam', buybackPublishedDate: '2026-12-08' })));
    assert.doesNotMatch(list.innerHTML, /IDR|Lokasi|Tidak dicantumkan|<dt>Publikasi buyback/);
    assert.match(list.innerHTML, /<dd>Emas batangan Antam<\/dd>/);

    dashboard.renderMetadata(officialResponse(ubsQuote({ productSeries: 'Classic', purity: '999.9', sellPublishedDate: '2026-09-06', buybackPublishedDate: '2026-09-05' })));
    assert.match(list.innerHTML, /Classic, kadar 999\.9/);
    assert.match(list.innerHTML, /<dt>Publikasi buyback<\/dt><dd>5 Sep 2026/);
});

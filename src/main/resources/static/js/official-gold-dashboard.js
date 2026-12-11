(function (globalScope) {
    'use strict';

    const { buildPriceWorkbook } = typeof module !== 'undefined' && module.exports
        ? require('./gold-price-xlsx.js')
        : globalScope.goldPriceXlsx || {};

    const BRANDS = Object.freeze(['ANTAM_GALERI24', 'UBS']);
    const BRAND_NAMES = Object.freeze({ ANTAM_GALERI24: 'Antam di Galeri 24', UBS: 'UBS' });
    const PRICE_NOTES = Object.freeze({
        ANTAM_GALERI24: 'Harga dalam rupiah dari toko Galeri 24. Nilai per gram dihitung dari harga beli.',
        UBS: 'Harga dalam rupiah dari UBS Lifestyle. Nilai per gram dihitung dari harga beli.'
    });
    const HISTORY_SIZE = 10;
    const TREND_SIZE = 90;
    const CHART_METRICS = Object.freeze({ sell: 'Harga beli pelanggan 1 gram', buyback: 'Buyback 1 gram' });

    function normalizeBrand(value) {
        const brand = String(value || '').trim().toUpperCase();
        return BRANDS.includes(brand) ? brand : BRANDS[0];
    }

    function numberValue(value) {
        if (value === null || value === undefined || value === '') return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function statusText(data) {
        return data?.fallback ? 'Salinan terakhir' : data?.cached ? 'Cache aktif' : 'Terhubung';
    }

    function formatMoney(value) {
        const amount = numberValue(value);
        if (amount === null) return 'Tidak dicantumkan';
        return new Intl.NumberFormat('id-ID', {
            style: 'currency',
            currency: 'IDR',
            maximumFractionDigits: 0
        }).format(amount);
    }

    /** Angka tanpa "Rp" untuk tabel yang satuannya sudah ditulis di judul. */
    function formatAmount(value) {
        const amount = numberValue(value);
        return amount === null ? '—' : amount.toLocaleString('id-ID', { maximumFractionDigits: 0 });
    }

    function formatWeight(value) {
        const weight = numberValue(value);
        if (weight === null) return 'Tidak dicantumkan';
        return `${weight.toLocaleString('id-ID', { maximumFractionDigits: 3 })} gram`;
    }

    function formatDate(value) {
        if (!value) return 'Tidak dicantumkan';
        const plainDate = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const date = plainDate
            ? new Date(Number(plainDate[1]), Number(plainDate[2]) - 1, Number(plainDate[3]))
            : new Date(value);
        if (Number.isNaN(date.getTime())) return 'Tidak dicantumkan';
        return new Intl.DateTimeFormat('id-ID', {
            day: 'numeric', month: 'short', year: 'numeric'
        }).format(date);
    }

    function formatShortDate(value) {
        if (!value) return '—';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '—';
        return new Intl.DateTimeFormat('id-ID', {
            day: '2-digit', month: 'short', timeZone: 'Asia/Jakarta'
        }).format(date);
    }

    function formatDateTime(value) {
        if (!value) return 'Tidak dicantumkan';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return 'Tidak dicantumkan';
        const output = new Intl.DateTimeFormat('id-ID', {
            day: 'numeric', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: false,
            timeZone: 'Asia/Jakarta'
        }).format(date);
        return `${output.replace(':', '.')} WIB`;
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function oneGram(quote) {
        const prices = Array.isArray(quote?.prices) ? quote.prices : [];
        return prices.find(item => numberValue(item?.weightGrams) === 1) || null;
    }

    function retailPrice(quote) {
        return numberValue(oneGram(quote)?.sellPrice);
    }

    function buybackPrice(quote) {
        return numberValue(oneGram(quote)?.buybackPrice);
    }

    function priceSpread(quote) {
        const sell = retailPrice(quote);
        const buyback = buybackPrice(quote);
        return sell === null || buyback === null ? null : sell - buyback;
    }

    function formatPercent(value) {
        return `${value.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`;
    }

    /** Label sumbu ringkas: 2.350.000 menjadi "2,35 jt"; jumlah desimal mengikuti langkah skala. */
    function formatAxisValue(value, step) {
        if (Math.abs(value) < 1000000) return value.toLocaleString('id-ID');
        const ratio = Math.abs(step || 1000000) / 1000000;
        const digits = Math.min(4, Math.max(2, Math.ceil(-Math.log10(ratio) - 1e-9)));
        return `${(value / 1000000).toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits })} jt`;
    }

    /** Jarak antarpengambilan yang dianggap "tidak ada data" dan digambar putus-putus. */
    const CHART_GAP_MS = 5 * 24 * 60 * 60 * 1000;

    /** Selisih harga terhadap publikasi sebelumnya yang tanggalnya berbeda; null bila belum ada pembanding. */
    function priceChange(quote, history) {
        const current = retailPrice(quote);
        const published = quote?.sellPublishedDate;
        if (current === null || !published) return null;
        const previous = (Array.isArray(history) ? history : []).find(item =>
            item?.quote?.sellPublishedDate && item.quote.sellPublishedDate < published && retailPrice(item.quote));
        if (!previous) return null;
        const base = retailPrice(previous.quote);
        return { amount: current - base, percent: ((current - base) / base) * 100, since: previous.quote.sellPublishedDate };
    }

    /** Skala sumbu dengan langkah bulat (1, 2, atau 5 kali pangkat 10). */
    function niceScale(low, high, count = 4) {
        const span = high - low || Math.max(Math.abs(high) * .02, 1);
        const rough = span / count;
        const power = 10 ** Math.floor(Math.log10(rough));
        const step = [1, 2, 5, 10].map(factor => factor * power).find(value => value >= rough);
        let min = Math.floor(low / step) * step;
        let max = Math.ceil(high / step) * step;
        if (min === max) {
            min = Math.max(0, min - step);
            max += step;
        }
        const ticks = [];
        for (let index = 0; index <= Math.round((max - min) / step); index += 1) ticks.push(min + index * step);
        return { min, max, ticks };
    }

    function csvCell(value) {
        if (typeof value === 'number') return String(value).replace('.', ',');
        const text = String(value ?? '');
        return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    /** Isi yang sama untuk Excel dan CSV: keterangan sumber, lalu harga per pecahan. */
    function exportData(response) {
        const quote = response.quote;
        const brand = normalizeBrand(quote.brand);
        const buybackDate = quote.buybackPublishedDate && quote.buybackPublishedDate !== quote.sellPublishedDate
            ? ` Publikasi buyback ${formatDate(quote.buybackPublishedDate)}.` : '';
        return {
            name: BRAND_NAMES[brand],
            title: `Harga emas ${BRAND_NAMES[brand]}`,
            published: `Publikasi ${formatDate(quote.sellPublishedDate)}.${buybackDate} Diambil ${formatDateTime(response.fetchedAt)}.`,
            priceType: brand === 'UBS' ? 'Harga resmi UBS' : 'Harga toko Galeri 24, bukan harga dari Antam',
            warning: response.fallback ? 'Salinan terakhir, bukan pembaruan harga. Sumber sedang tidak dapat diakses.' : '',
            url: safeUrl(quote.sourceUrls?.[0]),
            prices: (quote.prices || []).map(price => ({
                weight: numberValue(price.weightGrams), sell: numberValue(price.sellPrice), buyback: numberValue(price.buybackPrice)
            })).filter(price => price.weight)
        };
    }

    /**
     * Pemisahnya titik koma dan desimalnya koma, sesuai pengaturan regional Indonesia; dengan koma,
     * Excel dan WPS menaruh semua isi di satu kolom. Tanggal ditulis di keterangan karena CSV tidak
     * menyimpan lebar kolom dan sel tanggal akan tampil sebagai "########".
     */
    function buildCsv(response) {
        if (!response?.quote) return '';
        const data = exportData(response);
        return [
            [data.title],
            [data.published],
            [`Sumber: ${[response.quote.sourceName, data.url].filter(Boolean).join(', ')}`],
            [`${data.priceType}. Dalam rupiah, pajak tidak dirinci oleh sumber.`],
            ...(data.warning ? [[data.warning]] : []),
            [],
            ['Gram', 'Harga beli', 'Buyback', 'Selisih', 'Per gram'],
            ...data.prices.map(({ weight, sell, buyback }) => [
                weight, sell, buyback,
                sell === null || buyback === null ? null : sell - buyback,
                sell === null ? null : Math.round(sell / weight)
            ])
        ].map(row => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
    }

    function buildExcel(response) {
        if (!response?.quote || !buildPriceWorkbook) return null;
        const data = exportData(response);
        return buildPriceWorkbook({
            ...data,
            notes: [data.published],
            details: [
                { label: 'Sumber', value: response.quote.sourceName, url: data.url },
                { label: 'Produk', value: productText(response.quote) },
                { label: 'Jenis harga', value: data.priceType },
                { label: 'Pajak', value: 'Tidak dirinci oleh sumber' },
                { label: 'Selisih', value: 'Harga beli dikurangi buyback' },
                { label: 'Per gram', value: 'Harga beli dibagi berat' }
            ].filter(detail => detail.value)
        });
    }

    function productText(quote) {
        return [quote.productSeries, quote.purity && `kadar ${quote.purity}`].filter(Boolean).join(', ');
    }

    function safeUrl(value) {
        try {
            const url = new URL(value);
            return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
        } catch (_) {
            return null;
        }
    }

    class OfficialGoldDashboard {
        constructor(options = {}) {
            this.document = options.document || (typeof document !== 'undefined' ? document : null);
            this.window = options.window || (typeof window !== 'undefined' ? window : null);
            this.fetchImpl = options.fetch || (typeof fetch !== 'undefined' ? fetch.bind(globalScope) : null);
            this.latestEndpoint = options.latestEndpoint || '/gold-price/latest';
            this.historyEndpoint = options.historyEndpoint || '/gold-price/history';
            this.refreshEndpoint = options.refreshEndpoint || '/admin/api/gold-price/refresh';
            this.latestByBrand = { ANTAM_GALERI24: null, UBS: null };
            this.selectedBrand = BRANDS[0];
            this.historyPage = 0;
            this.historyState = null;
            this.trendItems = [];
            this.trendRequestId = 0;
            this.chartMetric = 'sell';
            this.chartModel = null;
            this.chartIndex = null;
            this.selectionVersion = 0;
            this.historyRequestId = 0;
            this.selectedControllers = [];
            this.activeHistoryController = null;
            this.backgroundControllers = { ANTAM_GALERI24: null, UBS: null };
            this.sourceErrors = { ANTAM_GALERI24: null, UBS: null };
            this.initialized = false;
        }

        el(id) {
            return this.document?.getElementById(id) || null;
        }

        csrfHeaders() {
            const token = this.document?.querySelector?.('meta[name="_csrf"]')?.content;
            const header = this.document?.querySelector?.('meta[name="_csrf_header"]')?.content;
            return token && header ? { [header]: token } : {};
        }

        init() {
            if (this.initialized || !this.document || !this.fetchImpl) return this;
            this.initialized = true;
            const urlBrand = this.window
                ? new URLSearchParams(this.window.location.search).get('brand')
                : null;
            this.selectedBrand = normalizeBrand(urlBrand);
            this.preparePriceLayout();
            this.bindEvents();
            this.jewelryTools = globalScope.JewelryBuybackTools?.attach(this);
            this.updateBrandTabs();
            this.loadSelection();
            this.loadOtherBrands();
            this.loadJewelry();
            return this;
        }

        preparePriceLayout() {
            const summary = this.el('summaryCards');
            const chart = this.el('chartShell');
            const comparison = this.el('comparisonGrid')?.closest?.('.comparison-section');
            // Halaman yang masih tersimpan di tab browser bisa memakai susunan HTML sebelumnya.
            if (summary && chart && comparison && summary.parentElement === chart.parentElement) {
                const overview = this.document.createElement('div');
                overview.className = 'price-overview';
                summary.before(overview);
                overview.append(summary, comparison);
                chart.classList.add('panel');
                const heading = this.el('comparisonHeading');
                if (heading) heading.textContent = 'Bandingkan harga 1 gram';
            }

            const unit = this.el('denominationSection')?.querySelector('.unit-note');
            const excel = this.el('exportExcelButton');
            const csv = this.el('exportCsvButton');
            if (unit && excel && csv) {
                const exports = this.document.createElement('div');
                exports.className = 'export-actions';
                exports.setAttribute('role', 'group');
                exports.setAttribute('aria-label', 'Ekspor harga per pecahan');
                unit.replaceWith(exports);
                exports.append(excel, csv);
            }
        }

        bindEvents() {
            this.document.querySelectorAll('.brand-tab').forEach(tab => {
                tab.addEventListener('click', () => this.selectBrand(tab.dataset.brand));
                tab.addEventListener('keydown', event => {
                    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                    event.preventDefault();
                    const step = event.key === 'ArrowRight' ? 1 : BRANDS.length - 1;
                    this.selectBrand(BRANDS[(BRANDS.indexOf(this.selectedBrand) + step) % BRANDS.length], true);
                });
            });
            this.el('refreshButton')?.addEventListener('click', () => this.refreshSelected());
            this.el('exportExcelButton')?.addEventListener('click', () => this.exportFile('Excel'));
            this.el('exportCsvButton')?.addEventListener('click', () => this.exportFile('CSV'));
            this.el('retryLatestButton')?.addEventListener('click', () => this.loadSelection());
            this.el('retryJewelryButton')?.addEventListener('click', () => this.loadJewelry());
            this.el('retryHistoryButton')?.addEventListener('click', () => {
                this.loadHistory().catch(() => null);
                if (!this.trendItems.length) this.loadTrend();
            });
            this.el('previousHistoryButton')?.addEventListener('click', () => this.changeHistoryPage(-1));
            this.el('nextHistoryButton')?.addEventListener('click', () => this.changeHistoryPage(1));
            this.el('historyBody')?.addEventListener('click', event => this.toggleHistoryDetail(event.target.closest('.detail-toggle')));
            this.document.querySelectorAll('[data-metric]').forEach(button => {
                button.addEventListener('click', () => this.selectChartMetric(button.dataset.metric));
            });
            this.bindChartEvents();
            this.bindNavHighlight();
        }

        /** Menandai menu (Harga, Pecahan, Riwayat) sesuai bagian halaman yang sedang dilihat. */
        bindNavHighlight() {
            const doc = this.document;
            const win = this.window;
            if (!doc?.querySelectorAll || typeof win?.addEventListener !== 'function') return;
            const links = Array.from(doc.querySelectorAll('.site-nav a[href^="#"]') || []);
            const targets = links.map(link => doc.getElementById(link.getAttribute('href').slice(1)));
            if (!links.length || targets.some(target => !target)) return;
            const offset = 120;
            let frame = 0;
            const update = () => {
                frame = 0;
                let active = 0;
                targets.forEach((target, index) => {
                    if (target.getBoundingClientRect().top <= offset) active = index;
                });
                const root = doc.documentElement;
                if (root && win.innerHeight + win.scrollY >= root.scrollHeight - 4) active = targets.length - 1;
                links.forEach((link, index) => {
                    if (index === active) link.setAttribute('aria-current', 'location');
                    else link.removeAttribute('aria-current');
                });
            };
            const schedule = () => {
                if (frame) return;
                frame = typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(update) : (update(), 0);
            };
            win.addEventListener('scroll', schedule, { passive: true });
            win.addEventListener('resize', schedule, { passive: true });
            update();
        }

        bindChartEvents() {
            const plot = this.el('chartPlot');
            if (!plot) return;
            const track = event => {
                if (!this.chartModel) return;
                const px = event.clientX - plot.getBoundingClientRect().left;
                const distances = this.chartModel.points.map(point => Math.abs(point.x - px));
                this.showChartPoint(distances.indexOf(Math.min(...distances)));
            };
            plot.addEventListener('pointermove', track);
            plot.addEventListener('pointerdown', track);
            plot.addEventListener('pointerleave', () => this.hideChartPoint());
            plot.addEventListener('blur', () => this.hideChartPoint());
            plot.addEventListener('keydown', event => {
                if (!this.chartModel) return;
                const last = this.chartModel.points.length - 1;
                const current = this.chartIndex;
                const target = {
                    ArrowLeft: current === null ? last : Math.max(0, current - 1),
                    ArrowRight: current === null ? last : Math.min(last, current + 1),
                    Home: 0,
                    End: last
                }[event.key];
                if (target === undefined) return;
                event.preventDefault();
                this.showChartPoint(target);
                const point = this.chartModel.points[target];
                this.announce(`${point.label}: ${formatMoney(point.value)}`);
            });
            if (typeof this.window?.ResizeObserver === 'function') {
                let width = 0;
                new this.window.ResizeObserver(entries => {
                    const next = Math.round(entries[0].contentRect.width);
                    if (next === width) return;
                    width = next;
                    if (this.chartModel) this.renderChart(this.trendItems);
                }).observe(plot);
            }
        }

        selectChartMetric(metric) {
            if (!CHART_METRICS[metric] || metric === this.chartMetric) return;
            this.chartMetric = metric;
            this.document.querySelectorAll('[data-metric]').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.metric === metric));
            });
            if (this.trendItems.length) this.renderChart(this.trendItems);
        }

        toggleHistoryDetail(button) {
            const row = button && this.el(button.getAttribute('aria-controls'));
            if (!row) return;
            row.hidden = !row.hidden;
            button.setAttribute('aria-expanded', String(!row.hidden));
        }

        selectBrand(brand, focusTab = false) {
            const normalized = normalizeBrand(brand);
            if (normalized === this.selectedBrand && this.latestByBrand[normalized]) {
                if (focusTab) this.el(`tab${normalized}`)?.focus();
                return;
            }
            this.selectedBrand = normalized;
            this.historyPage = 0;
            this.historyState = null;
            this.historyRequestId += 1;
            this.backgroundControllers[normalized]?.abort();
            this.backgroundControllers[normalized] = null;
            this.updateBrandTabs();
            if (focusTab) this.el(`tab${normalized}`)?.focus();
            if (this.window?.history?.replaceState) {
                const url = new URL(this.window.location.href);
                url.searchParams.set('brand', normalized);
                this.window.history.replaceState({}, '', url);
            }
            this.loadSelection();
            this.loadOtherBrands();
        }

        updateBrandTabs() {
            BRANDS.forEach(brand => {
                const tab = this.el(`tab${brand}`);
                if (!tab) return;
                const active = brand === this.selectedBrand;
                tab.setAttribute('aria-selected', String(active));
                tab.tabIndex = active ? 0 : -1;
            });
            const panel = this.el('brandPanel');
            if (panel) {
                panel.setAttribute('aria-labelledby', `tab${this.selectedBrand}`);
                panel.setAttribute('data-brand-theme', this.selectedBrand);
            }
            const historyBrand = this.el('historyBrand');
            if (historyBrand) historyBrand.textContent = BRAND_NAMES[this.selectedBrand];
        }

        cancelSelectionRequests() {
            this.selectedControllers.forEach(controller => controller.abort());
            this.selectedControllers = [];
            this.activeHistoryController?.abort();
            this.activeHistoryController = null;
        }

        async loadSelection() {
            this.cancelSelectionRequests();
            const version = ++this.selectionVersion;
            const brand = this.selectedBrand;
            const latestController = new AbortController();
            const historyController = new AbortController();
            this.activeHistoryController = historyController;
            this.selectedControllers = [latestController, historyController];
            this.setLatestLoading();
            this.setHistoryLoading();

            try {
                await this.loadLatest(brand, {
                    render: true,
                    version,
                    signal: latestController.signal,
                    statusGuard: () => version === this.selectionVersion && brand === this.selectedBrand
                });
            } catch (error) {
                if (error.name === 'AbortError') return;
            }
            if (version !== this.selectionVersion || historyController.signal.aborted) return;
            await Promise.all([
                this.loadHistory({ version, signal: historyController.signal }).catch(() => null),
                this.loadTrend({ version, signal: latestController.signal })
            ]);
        }

        loadOtherBrands() {
            return Promise.all(BRANDS.filter(brand => brand !== this.selectedBrand).map(brand => this.loadInBackground(brand)));
        }

        async loadInBackground(brand) {
            if (this.latestByBrand[brand]) {
                this.renderComparison();
                return;
            }
            this.backgroundControllers[brand]?.abort();
            const controller = new AbortController();
            this.backgroundControllers[brand] = controller;
            try {
                await this.loadLatest(brand, {
                    render: false,
                    signal: controller.signal,
                    statusGuard: () => this.backgroundControllers[brand] === controller && brand !== this.selectedBrand
                });
            } catch (error) {
                if (error.name !== 'AbortError' && this.backgroundControllers[brand] === controller) this.renderComparison();
            } finally {
                if (this.backgroundControllers[brand] === controller) this.backgroundControllers[brand] = null;
            }
        }

        async requestJson(url, options = {}) {
            const { headers = {}, ...requestOptions } = options;
            const response = await this.fetchImpl(url, {
                credentials: 'same-origin',
                ...requestOptions,
                headers: { Accept: 'application/json', ...headers }
            });
            let payload = null;
            try {
                payload = await response.json();
            } catch (_) {
                payload = null;
            }
            if (!response.ok || payload?.success === false) {
                throw new Error(payload?.message || `Permintaan gagal (${response.status})`);
            }
            return payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
        }

        async loadJewelry() {
            const container = this.el('jewelryPrices');
            const notice = this.el('jewelryNotice');
            const retry = this.el('retryJewelryButton');
            if (!container || !notice || !retry || retry.disabled) return;

            retry.disabled = true;
            retry.textContent = 'Memuat…';
            container.setAttribute('aria-busy', 'true');
            try {
                const data = await this.requestJson('/gold-price/jewelry/buyback/latest');
                const quote = data?.quote;
                if (quote?.currency !== 'IDR' || !Array.isArray(quote.prices)) {
                    throw new Error('Format harga perhiasan belum dapat dibaca.');
                }
                const featured = ['22K', '18K'].map(karat => quote.prices.find(price => price.karat === karat));
                if (featured.some(price => !price)) throw new Error('Harga 22K dan 18K belum tersedia.');
                const others = quote.prices.filter(price => !featured.includes(price)).reverse();
                const expanded = container.querySelector('details')?.open;
                container.innerHTML = `
                    <div class="jewelry-featured">
                        ${featured.map(price => `<div class="jewelry-rate">
                            <h3>${escapeHtml(price.karat)}</h3>
                            <strong>${escapeHtml(formatMoney(price.buybackPricePerGram))}</strong>
                            <span>per gram</span>
                        </div>`).join('')}
                    </div>
                    <dl class="jewelry-dates">
                        <div><dt>Publikasi sumber</dt><dd>${escapeHtml(formatDate(quote.publishedDate))}</dd></div>
                        <div><dt>Data diambil</dt><dd>${escapeHtml(formatDateTime(data.fetchedAt))}</dd></div>
                    </dl>
                    ${others.length ? `<details class="jewelry-details"${expanded ? ' open' : ''}>
                        <summary>Kadar lainnya</summary>
                        <table class="data-table">
                            <thead><tr><th scope="col">Kadar</th><th scope="col">Buyback per gram</th></tr></thead>
                            <tbody>${others.map(price => `<tr>
                                <td>${escapeHtml(price.karat)}</td>
                                <td>${escapeHtml(formatMoney(price.buybackPricePerGram))}</td>
                            </tr>`).join('')}</tbody>
                        </table>
                    </details>` : ''}`;
                notice.textContent = data.fallback ? data.warning || 'Harga dari pengambilan terakhir.' : '';
                notice.hidden = !notice.textContent;
                this.jewelryTools?.setQuote(data);
            } catch (error) {
                if (!container.querySelector('.jewelry-featured')) container.textContent = '';
                notice.textContent = error.message || 'Harga perhiasan belum dapat dimuat.';
                notice.hidden = false;
            } finally {
                container.setAttribute('aria-busy', 'false');
                retry.textContent = 'Muat ulang';
                retry.disabled = false;
            }
        }

        async loadLatest(brand, options = {}) {
            const normalized = normalizeBrand(brand);
            try {
                const data = await this.requestJson(`${this.latestEndpoint}?brand=${encodeURIComponent(normalized)}`, {
                    signal: options.signal
                });
                if (!data?.quote) throw new Error('Struktur data harga tidak lengkap.');
                this.latestByBrand[normalized] = data;
                if (!options.statusGuard || options.statusGuard()) this.renderSourceStatus(normalized, data);
                this.renderComparison();
                if (options.render && normalized === this.selectedBrand && (options.version === undefined || options.version === this.selectionVersion)) {
                    this.renderLatest(data);
                }
                return data;
            } catch (error) {
                if (error.name === 'AbortError') throw error;
                if (!options.statusGuard || options.statusGuard()) this.renderSourceError(normalized, error.message);
                if (options.render && normalized === this.selectedBrand && (options.version === undefined || options.version === this.selectionVersion)) {
                    this.renderLatestError(error.message);
                }
                throw error;
            }
        }

        setLatestLoading() {
            const panel = this.el('brandPanel');
            if (panel) panel.setAttribute('aria-busy', 'true');
            const error = this.el('latestError');
            if (error) error.hidden = true;
            const notice = this.el('dataNotice');
            if (notice) notice.hidden = true;
            const summary = this.el('summaryCards');
            if (summary) {
                summary.innerHTML = '<div class="summary-item lead"><span class="skeleton skeleton-label"></span><span class="skeleton skeleton-value"></span></div>'
                    + '<div class="summary-metrics">'
                    + '<div class="summary-item"><span class="skeleton skeleton-label"></span><span class="skeleton skeleton-note"></span></div>'.repeat(2)
                    + '</div>';
            }
            const body = this.el('denominationBody');
            if (body) body.innerHTML = '<tr><td colspan="4"><div class="table-loading"><span class="spinner" aria-hidden="true"></span>Memuat harga…</div></td></tr>';
            const subtitle = this.el('denominationSubtitle');
            if (subtitle) subtitle.textContent = 'Memuat nilai dari sumber…';
            const metadata = this.el('sourceMetadata');
            if (metadata) metadata.innerHTML = Array.from({ length: 4 }, () => '<div><dt><span class="skeleton skeleton-meta"></span></dt><dd><span class="skeleton skeleton-meta"></span></dd></div>').join('');
            const links = this.el('sourceLinks');
            if (links) links.innerHTML = '';
            this.setExportEnabled(false);
        }

        renderLatest(data) {
            const quote = data.quote;
            const brand = normalizeBrand(quote.brand);
            const panel = this.el('brandPanel');
            if (panel) panel.setAttribute('aria-busy', 'false');
            const error = this.el('latestError');
            if (error) error.hidden = true;
            this.renderNotice(data);
            this.renderSummary(quote, data.fetchedAt);
            this.renderDenominations(quote);
            this.renderMetadata(data);
            this.setExportEnabled(true);
            this.announce(`Harga ${BRAND_NAMES[brand]} berhasil ditampilkan.`);
        }

        renderNotice(data) {
            const notice = this.el('dataNotice');
            const text = this.el('dataNoticeText');
            if (!notice || !text) return;
            // Cache adalah kondisi normal; statusnya sudah tampil di tab merek dan detail sumber.
            const message = data.fallback
                ? (data.warning || 'Sumber sedang tidak tersedia. Salinan data terakhir sedang ditampilkan.')
                : data.warning;
            notice.hidden = !message;
            text.textContent = message || '';
        }

        renderSummary(quote, fetchedAt) {
            const container = this.el('summaryCards');
            if (!container) return;
            const spread = priceSpread(quote);
            const sell = retailPrice(quote);
            const differentBuybackDate = quote.buybackPublishedDate && quote.buybackPublishedDate !== quote.sellPublishedDate;
            const spreadPercent = spread !== null && sell ? ` · ${formatPercent((spread / sell) * 100)} dari harga beli` : '';
            const items = [
                ['Buyback', formatMoney(buybackPrice(quote)), differentBuybackDate ? `Publikasi ${formatDate(quote.buybackPublishedDate)}` : 'Saat dijual kembali'],
                ['Selisih', formatMoney(spread), `Harga beli − buyback${spreadPercent}`]
            ];
            container.innerHTML = `<div class="summary-item lead">
                    <div class="summary-heading">
                        <span class="summary-label">Harga beli</span>
                        <span class="summary-unit">Per 1 gram</span>
                    </div>
                    <strong class="summary-value">${escapeHtml(formatMoney(sell))}</strong>
                    <span class="price-change" id="priceChange"></span>
                </div>
                <div class="summary-metrics">
                    ${items.map(([label, value, note]) => `<div class="summary-item">
                        <span class="summary-label">${escapeHtml(label)}</span>
                        <strong class="summary-value">${escapeHtml(value)}</strong>
                        <span class="summary-note">${escapeHtml(note)}</span>
                    </div>`).join('')}
                </div>
                <div class="summary-dates">
                    <div><span>Publikasi harga beli</span><strong>${escapeHtml(formatDate(quote.sellPublishedDate))}</strong></div>
                    <div><span>Data diambil</span><strong>${escapeHtml(formatDateTime(fetchedAt))}</strong></div>
                </div>`;
            this.renderPriceChange();
        }

        renderPriceChange() {
            const target = this.el('priceChange');
            if (!target) return;
            const change = priceChange(this.latestByBrand[this.selectedBrand]?.quote, this.trendItems);
            if (!change) {
                target.textContent = '';
                return;
            }
            const direction = change.amount > 0 ? 'up' : change.amount < 0 ? 'down' : 'flat';
            const since = escapeHtml(formatDate(change.since));
            target.dataset.direction = direction;
            target.innerHTML = direction === 'flat'
                ? `Tetap sejak ${since}`
                : `<strong>${direction === 'up' ? 'Naik' : 'Turun'} ${escapeHtml(formatMoney(Math.abs(change.amount)))} (${formatPercent(Math.abs(change.percent))})</strong> sejak ${since}`;
        }

        renderDenominations(quote) {
            const brand = normalizeBrand(quote.brand);
            const body = this.el('denominationBody');
            const caption = this.el('denominationCaption');
            const subtitle = this.el('denominationSubtitle');
            const prices = Array.isArray(quote.prices) ? quote.prices : [];
            if (caption) caption.textContent = `Daftar harga ${BRAND_NAMES[brand]} per pecahan dalam rupiah`;
            if (subtitle) subtitle.textContent = PRICE_NOTES[brand];
            if (!body) return;
            body.innerHTML = prices.length ? prices.map(price => {
                const weight = numberValue(price.weightGrams);
                const retail = numberValue(price.sellPrice);
                const perGram = weight && retail !== null ? formatAmount(retail / weight) : '—';
                const mobilePerGram = weight !== 1 && perGram !== '—' ? `<small class="mobile-per-gram">${perGram}/g</small>` : '';
                return `<tr>
                    <td><span class="weight-value">${escapeHtml(formatWeight(price.weightGrams))}</span></td>
                    <td class="price-cell">${formatAmount(price.sellPrice)}${mobilePerGram}</td>
                    <td class="muted-cell">${formatAmount(price.buybackPrice)}</td>
                    <td class="muted-cell per-gram">${perGram}</td>
                </tr>`;
            }).join('') : this.emptyTableRow(4, `Belum ada pecahan ${BRAND_NAMES[brand]} yang dapat ditampilkan.`);
        }

        emptyTableRow(columns, message) {
            return `<tr><td colspan="${columns}"><div class="empty-state">${escapeHtml(message)}</div></td></tr>`;
        }

        renderMetadata(data) {
            const quote = data.quote;
            const buybackPublished = quote.buybackPublishedAt
                ? formatDateTime(quote.buybackPublishedAt)
                : quote.buybackPublishedDate !== quote.sellPublishedDate && formatDate(quote.buybackPublishedDate);
            // Baris yang tidak diterbitkan sumber dilewati; status data sudah tampil di kartu sumber.
            const entries = [
                ['Sumber', quote.sourceName],
                ['Produk', productText(quote)],
                ['Lokasi', quote.location],
                ['Publikasi harga beli', formatDate(quote.sellPublishedDate)],
                ['Publikasi buyback', buybackPublished],
                ['Data diambil', formatDateTime(data.fetchedAt)],
                ['Pajak', 'Tidak dirinci']
            ].filter(([, value]) => value);
            const list = this.el('sourceMetadata');
            if (list) list.innerHTML = entries.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
            const links = this.el('sourceLinks');
            if (links) {
                const urls = (quote.sourceUrls || []).map(safeUrl).filter(Boolean);
                links.innerHTML = urls.map(url => `<a class="source-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Buka sumber <span aria-hidden="true">↗</span></a>`).join('');
            }
        }

        renderLatestError(message) {
            const panel = this.el('brandPanel');
            if (panel) panel.setAttribute('aria-busy', 'false');
            const error = this.el('latestError');
            const text = this.el('latestErrorText');
            if (error) error.hidden = false;
            if (text) text.textContent = message || 'Periksa koneksi, lalu coba lagi.';
            const summary = this.el('summaryCards');
            if (summary) summary.innerHTML = '<div class="empty-state">Ringkasan harga belum tersedia.</div>';
            const body = this.el('denominationBody');
            if (body) body.innerHTML = this.emptyTableRow(4, 'Data harga belum tersedia.');
            const subtitle = this.el('denominationSubtitle');
            if (subtitle) subtitle.textContent = `Data ${BRAND_NAMES[this.selectedBrand]} belum tersedia.`;
            const metadata = this.el('sourceMetadata');
            if (metadata) metadata.innerHTML = '<div><dt>Status</dt><dd>Data sumber belum tersedia</dd></div>';
            const links = this.el('sourceLinks');
            if (links) links.innerHTML = '';
            this.setExportEnabled(false);
            this.announce('Data terbaru belum dapat ditampilkan.');
        }

        renderSourceStatus(brand, data) {
            const card = this.el(`sourceStatus${brand}`);
            this.sourceErrors[brand] = null;
            if (!card) {
                this.updateAggregateSourceStatus();
                return;
            }
            const state = data.fallback ? 'fallback' : data.cached ? 'cached' : 'fresh';
            const status = data.fallback ? statusText(data) : 'Data tersedia';
            card.dataset.state = state;
            card.innerHTML = `<span class="status-label">${escapeHtml(status)}</span>`;
            const price = this.el(`tabPrice${brand}`);
            if (price) price.textContent = formatMoney(retailPrice(data.quote));
            this.updateAggregateSourceStatus();
        }

        renderSourceError(brand, message) {
            const card = this.el(`sourceStatus${brand}`);
            this.sourceErrors[brand] = message || 'Sumber belum dapat dihubungi';
            if (!card) {
                this.updateAggregateSourceStatus();
                return;
            }
            card.dataset.state = 'error';
            card.innerHTML = `<span class="status-label">Bermasalah</span><span class="status-time">, ${escapeHtml(message || 'sumber belum dapat dihubungi')}</span>`;
            this.updateAggregateSourceStatus();
        }

        updateAggregateSourceStatus() {
            const status = this.el('sourceSummary');
            const title = this.el('sourceSummaryTitle');
            const text = this.el('sourceSummaryText');
            if (!status || !title || !text) return;

            const failed = BRANDS.filter(brand => this.sourceErrors[brand]);
            const fallback = BRANDS.filter(brand => this.latestByBrand[brand]?.fallback);
            const available = BRANDS.filter(brand => this.latestByBrand[brand]?.quote);
            if (failed.length) {
                status.dataset.state = 'error';
                title.textContent = 'Sumber bermasalah';
                text.textContent = `${failed.map(brand => BRAND_NAMES[brand]).join(' dan ')} belum dapat diperiksa.`;
            } else if (fallback.length) {
                status.dataset.state = 'fallback';
                title.textContent = 'Memakai salinan terakhir';
                text.textContent = `${fallback.map(brand => BRAND_NAMES[brand]).join(' dan ')} belum menghasilkan pembaruan.`;
            } else if (available.length === BRANDS.length) {
                status.dataset.state = 'available';
                title.textContent = 'Sumber tersedia';
                text.textContent = 'Data Galeri 24 dan UBS telah dimuat.';
            } else {
                status.dataset.state = 'loading';
                title.textContent = 'Memeriksa sumber';
                text.textContent = available.length
                    ? `${available.map(brand => BRAND_NAMES[brand]).join(' dan ')} tersedia; menunggu sumber lainnya.`
                    : 'Galeri 24 dan UBS Lifestyle';
            }
        }

        renderComparison() {
            const container = this.el('comparisonGrid');
            if (!container) return;
            const quotes = BRANDS.map(brand => this.latestByBrand[brand]?.quote || null);
            if (!quotes.some(Boolean)) {
                const failed = BRANDS.every(brand => this.sourceErrors[brand]);
                container.setAttribute('aria-busy', String(!failed));
                container.innerHTML = failed
                    ? '<div class="empty-state">Perbandingan belum tersedia karena kedua sumber bermasalah.</div>'
                    : '<div class="table-loading"><span class="spinner" aria-hidden="true"></span>Menyiapkan perbandingan…</div>';
                return;
            }
            container.setAttribute('aria-busy', 'false');
            const row = (label, read) => `<tr><th scope="row">${label}</th>${quotes.map(quote => {
                const value = quote ? read(quote) : null;
                return `<td>${value === null ? '—' : escapeHtml(formatMoney(value))}</td>`;
            }).join('')}</tr>`;

            const antamName = BRAND_NAMES.ANTAM_GALERI24;
            const [antamSell, ubsSell] = quotes.map(quote => (quote ? retailPrice(quote) : null));
            const [antamDate, ubsDate] = quotes.map(quote => quote?.sellPublishedDate);
            let result = '';
            let tone = 'neutral';
            if (antamSell !== null && ubsSell !== null) {
                if (!antamDate || !ubsDate) {
                    result = 'Kesimpulan harga beli membutuhkan tanggal publikasi kedua sumber.';
                    tone = 'warning';
                } else if (antamDate !== ubsDate) {
                    result = 'Tanggal publikasi berbeda. Kesimpulan harga beli berlaku saat tanggalnya sama.';
                    tone = 'warning';
                } else if (BRANDS.some(brand => this.sourceErrors[brand] || this.latestByBrand[brand]?.fallback)) {
                    result = 'Kesimpulan harga beli menunggu pembaruan dari kedua sumber.';
                    tone = 'warning';
                } else {
                    const gap = antamSell - ubsSell;
                    result = gap === 0
                        ? `Harga beli ${antamName} dan UBS sama.`
                        : `Harga beli ${gap > 0 ? 'UBS' : antamName} lebih rendah ${formatMoney(Math.abs(gap))}.`;
                }
            }

            const states = BRANDS.map((brand, index) => {
                const error = this.sourceErrors[brand];
                if (error) {
                    const detail = quotes[index]
                        ? 'Pembaruan terakhir gagal diperiksa; nilai tersimpan sebelumnya tetap ditampilkan.'
                        : error;
                    return `<p class="comparison-basis"><span class="status-badge danger">${BRAND_NAMES[brand]}: Bermasalah</span> ${escapeHtml(detail)}</p>`;
                }
                if (!quotes[index]) return `<p class="comparison-basis">Data ${BRAND_NAMES[brand]} masih dimuat.</p>`;
                if (this.latestByBrand[brand].fallback) {
                    return `<p class="comparison-basis"><span class="status-badge warning">${BRAND_NAMES[brand]}: ${statusText(this.latestByBrand[brand])}</span></p>`;
                }
                return '';
            }).join('');

            const dateLabel = date => date ? `<small class="comparison-date">${escapeHtml(formatDate(date))}</small>` : '';
            container.innerHTML = `
                <table class="comparison-table">
                    <thead><tr><th scope="col">Sumber</th><th scope="col"><span class="brand-key galeri24">Antam<span class="comparison-retailer"> (Galeri 24)</span></span>${dateLabel(antamDate)}</th><th scope="col"><span class="brand-key ubs">UBS</span>${dateLabel(ubsDate)}</th></tr></thead>
                    <tbody>${row('Harga beli', retailPrice)}${row('Buyback', buybackPrice)}${row('Selisih', priceSpread)}</tbody>
                </table>
                ${result ? `<p class="comparison-result" data-tone="${tone}">${escapeHtml(result)}</p>` : ''}
                <p class="comparison-basis">Antam memakai harga toko Galeri 24.</p>${states}`;
        }

        setHistoryLoading({ keepTrend = false } = {}) {
            if (!keepTrend) {
                this.trendItems = [];
                this.trendRequestId += 1;
                this.clearChart(`Memuat riwayat ${BRAND_NAMES[this.selectedBrand]}.`, true, 'Memuat…');
            }
            const error = this.el('historyError');
            if (error) error.hidden = true;
            const body = this.el('historyBody');
            if (body) body.innerHTML = '<tr><td colspan="6"><div class="table-loading"><span class="spinner" aria-hidden="true"></span>Memuat riwayat…</div></td></tr>';
            const previous = this.el('previousHistoryButton');
            const next = this.el('nextHistoryButton');
            if (previous) previous.disabled = true;
            if (next) next.disabled = true;
            const total = this.el('historyTotal');
            if (total) total.textContent = '— data';
        }

        async loadHistory(options = {}) {
            const brand = this.selectedBrand;
            const version = options.version ?? this.selectionVersion;
            const page = options.page ?? this.historyPage;
            const requestId = ++this.historyRequestId;
            try {
                const data = await this.requestJson(`${this.historyEndpoint}?brand=${encodeURIComponent(brand)}&page=${page}&size=${HISTORY_SIZE}`, {
                    signal: options.signal
                });
                if (brand !== this.selectedBrand || version !== this.selectionVersion || page !== this.historyPage || requestId !== this.historyRequestId) return null;
                this.historyState = data;
                this.renderHistory(data);
                return data;
            } catch (error) {
                if (error.name === 'AbortError') throw error;
                if (brand === this.selectedBrand && version === this.selectionVersion && page === this.historyPage && requestId === this.historyRequestId) this.renderHistoryError(error.message);
                throw error;
            }
        }

        /** Grafik memakai rentang sendiri agar tidak berubah saat halaman riwayat digeser. */
        async loadTrend(options = {}) {
            const brand = this.selectedBrand;
            const version = options.version ?? this.selectionVersion;
            const requestId = ++this.trendRequestId;
            const isCurrent = () => brand === this.selectedBrand && version === this.selectionVersion && requestId === this.trendRequestId;
            try {
                const data = await this.requestJson(`${this.historyEndpoint}?brand=${encodeURIComponent(brand)}&page=0&size=${TREND_SIZE}`, {
                    signal: options.signal
                });
                if (!isCurrent()) return;
                this.trendItems = Array.isArray(data?.content) ? data.content : [];
                this.renderChart(this.trendItems);
                this.renderPriceChange();
            } catch (error) {
                if (error.name !== 'AbortError' && isCurrent()) this.clearChart('Tren harga belum dapat dimuat.');
            }
        }

        renderHistory(data) {
            const content = Array.isArray(data?.content) ? data.content : [];
            const total = numberValue(data?.totalElements) ?? content.length;
            const totalPages = Math.max(0, numberValue(data?.totalPages) ?? 0);
            const page = Math.max(0, numberValue(data?.page) ?? this.historyPage);
            this.historyPage = page;
            const totalLabel = this.el('historyTotal');
            if (totalLabel) totalLabel.textContent = `${total.toLocaleString('id-ID')} data`;
            const error = this.el('historyError');
            if (error) error.hidden = true;
            const body = this.el('historyBody');
            if (body) {
                body.innerHTML = content.length
                    ? content.map((item, index) => this.historyRow(item, index)).join('')
                    : this.emptyTableRow(6, `Riwayat ${BRAND_NAMES[this.selectedBrand]} akan muncul setelah data pertama tersimpan.`);
            }
            this.renderPagination(page, totalPages, total);
        }

        historyRow(item, index = 0) {
            const quote = item?.quote || {};
            const prices = Array.isArray(quote.prices) ? quote.prices : [];
            const status = item?.fallback ? ['Salinan terakhir', 'warning'] : ['Tersimpan', 'success'];
            const detailId = `historyDetail${index}`;
            const fetchedAt = escapeHtml(formatDateTime(item?.fetchedAt));
            const toggle = prices.length
                ? `<button class="detail-toggle" type="button" aria-expanded="false" aria-controls="${detailId}">Rincian<span class="sr-only"> ${fetchedAt}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`
                : '<span class="muted-cell">—</span>';
            const detailRow = prices.length
                ? `<tr class="history-detail-row" id="${detailId}" hidden><td colspan="6"><ul class="history-denominations">${prices.map(price => `<li><span>${escapeHtml(formatWeight(price.weightGrams))}</span><strong>${escapeHtml(formatMoney(price.sellPrice))}</strong></li>`).join('')}</ul></td></tr>`
                : '';
            return `<tr>
                <td data-label="Diambil">${fetchedAt}</td>
                <td data-label="Publikasi harga">${escapeHtml(formatDate(quote.sellPublishedDate))}</td>
                <td data-label="Harga beli pelanggan 1 g">${escapeHtml(formatMoney(retailPrice(quote)))}</td>
                <td data-label="Buyback 1 g">${escapeHtml(formatMoney(buybackPrice(quote)))}</td>
                <td data-label="Status"><span class="status-badge ${status[1]}">${status[0]}</span></td>
                <td data-label="Rincian">${toggle}</td>
            </tr>${detailRow}`;
        }

        renderHistoryError(message) {
            const error = this.el('historyError');
            const text = this.el('historyErrorText');
            if (error) error.hidden = false;
            if (text) text.textContent = message || 'Riwayat belum dapat dimuat.';
            const body = this.el('historyBody');
            if (body) body.innerHTML = this.emptyTableRow(6, 'Riwayat belum dapat ditampilkan. Data terbaru di atas tetap dapat digunakan.');
            this.renderPagination(0, 0, 0);
        }

        renderPagination(page, totalPages, total) {
            const pagination = this.el('historyPagination');
            const previous = this.el('previousHistoryButton');
            const next = this.el('nextHistoryButton');
            const label = this.el('historyPageLabel');
            if (!pagination) return;
            pagination.hidden = total === 0;
            if (previous) previous.disabled = page <= 0;
            if (next) next.disabled = totalPages <= 0 || page >= totalPages - 1;
            if (label) label.textContent = totalPages > 0 ? `Halaman ${page + 1} dari ${totalPages}` : 'Halaman 1';
        }

        changeHistoryPage(offset) {
            const totalPages = Math.max(0, numberValue(this.historyState?.totalPages) ?? 0);
            const nextPage = Math.min(Math.max(0, this.historyPage + offset), Math.max(0, totalPages - 1));
            if (nextPage === this.historyPage) return;
            this.historyPage = nextPage;
            this.setHistoryLoading({ keepTrend: true });
            this.activeHistoryController?.abort();
            const controller = new AbortController();
            this.activeHistoryController = controller;
            this.selectedControllers.push(controller);
            this.loadHistory({ version: this.selectionVersion, page: nextPage, signal: controller.signal })
                .catch(error => {
                    if (error.name !== 'AbortError') return null;
                    return null;
                });
        }

        clearChart(description, busy = false, rangeLabel = 'Belum ada data') {
            this.chartModel = null;
            this.hideChartPoint();
            const empty = this.el('chartEmpty');
            if (empty) {
                empty.hidden = false;
                empty.textContent = description;
            }
            const chart = this.el('chartShell');
            if (chart) chart.setAttribute('aria-busy', String(busy));
            const grid = this.el('chartGrid');
            const area = this.el('chartArea');
            const line = this.el('chartLine');
            const gapLine = this.el('chartGapLine');
            const dots = this.el('chartDots');
            const points = this.el('chartPoints');
            const note = this.el('chartNote');
            if (grid) grid.innerHTML = '';
            if (area) area.setAttribute('d', '');
            if (line) line.setAttribute('d', '');
            if (gapLine) gapLine.setAttribute('d', '');
            if (dots) dots.innerHTML = '';
            if (points) points.innerHTML = '';
            if (note) note.hidden = true;
            const range = this.el('chartRange');
            if (range) range.textContent = rangeLabel;
            const desc = this.el('trendChartDescription');
            if (desc) desc.textContent = description;
        }

        renderChart(content) {
            const readValue = this.chartMetric === 'buyback' ? buybackPrice : retailPrice;
            const points = content
                .map(item => ({
                    value: readValue(item?.quote),
                    time: new Date(item?.fetchedAt).getTime(),
                    date: item?.fetchedAt,
                    label: formatDateTime(item?.fetchedAt)
                }))
                .filter(point => Number.isFinite(point.value) && Number.isFinite(point.time))
                .reverse();
            if (points.length < 2) {
                this.clearChart(points.length
                    ? 'Baru ada satu data tersimpan. Tren muncul setelah pengambilan berikutnya.'
                    : 'Belum ada riwayat harga untuk ditampilkan.', false, points.length ? '1 data tersimpan' : 'Belum ada data');
                return;
            }

            const plot = this.el('chartPlot');
            const width = Math.max(260, plot?.clientWidth || 760);
            const height = plot?.clientHeight || 270;
            const pad = { top: 16, right: 18, bottom: 28, left: 66 };
            const values = points.map(point => point.value);
            const rawMin = Math.min(...values);
            const rawMax = Math.max(...values);
            const scale = niceScale(rawMin, rawMax);
            const plotWidth = width - pad.left - pad.right;
            const bottom = height - pad.bottom;
            const start = points[0].time;
            const duration = points[points.length - 1].time - start || 1;
            points.forEach(point => {
                point.x = pad.left + ((point.time - start) / duration) * plotWidth;
                point.y = pad.top + ((scale.max - point.value) / (scale.max - scale.min)) * (bottom - pad.top);
            });
            const last = points[points.length - 1];
            const linePath = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
            // Ruas dengan jeda panjang digambar putus-putus agar tidak terlihat seperti data harian.
            let solidPath = '';
            let gapPath = '';
            points.slice(1).forEach((point, index) => {
                const previous = points[index];
                const segment = `M ${previous.x.toFixed(2)} ${previous.y.toFixed(2)} L ${point.x.toFixed(2)} ${point.y.toFixed(2)} `;
                if (point.time - previous.time > CHART_GAP_MS) gapPath += segment;
                else solidPath += segment;
            });
            const step = scale.ticks.length > 1 ? scale.ticks[1] - scale.ticks[0] : 0;

            const grid = this.el('chartGrid');
            if (grid) {
                const rows = scale.ticks.map(tick => {
                    const y = pad.top + ((scale.max - tick) / (scale.max - scale.min)) * (bottom - pad.top);
                    return `<line class="chart-grid-line" x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"></line>
                        <text class="chart-grid-label" text-anchor="end" x="${pad.left - 10}" y="${(y + 4).toFixed(1)}">${escapeHtml(formatAxisValue(tick, step))}</text>`;
                });
                // Label tanggal berjarak sama menurut waktu; tanggal yang berulang dilewati.
                const steps = Math.max(1, Math.min(6, Math.floor(plotWidth / 110)));
                let previousLabel = '';
                const dates = Array.from({ length: steps + 1 }, (_, index) => {
                    const label = formatShortDate(start + (index / steps) * duration);
                    if (label === previousLabel) return '';
                    previousLabel = label;
                    const anchor = index === 0 ? 'start' : index === steps ? 'end' : 'middle';
                    return `<text class="chart-grid-label" text-anchor="${anchor}" x="${(pad.left + (index / steps) * plotWidth).toFixed(1)}" y="${height - 6}">${escapeHtml(label)}</text>`;
                });
                grid.innerHTML = rows.concat(dates).join('');
            }
            this.el('trendChart')?.setAttribute('viewBox', `0 0 ${width} ${height}`);
            this.el('chartArea')?.setAttribute('d', `${linePath} L ${last.x.toFixed(2)} ${bottom} L ${points[0].x.toFixed(2)} ${bottom} Z`);
            this.el('chartLine')?.setAttribute('d', solidPath.trim());
            this.el('chartGapLine')?.setAttribute('d', gapPath.trim());
            const dots = this.el('chartDots');
            if (dots) {
                dots.innerHTML = points.length <= 60
                    ? points.map(point => `<circle class="chart-dot" cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="4"></circle>`).join('')
                    : '';
            }
            const note = this.el('chartNote');
            if (note) note.hidden = !gapPath;
            this.chartModel = { points, width, top: pad.top, bottom };
            this.hideChartPoint();
            const empty = this.el('chartEmpty');
            if (empty) empty.hidden = true;
            const range = this.el('chartRange');
            if (range) range.textContent = `${points.length} pengambilan terakhir, ${formatMoney(rawMin)} sampai ${formatMoney(rawMax)}`;
            const desc = this.el('trendChartDescription');
            if (desc) desc.textContent = `${CHART_METRICS[this.chartMetric]}: ${points.length} titik riwayat, dari ${formatMoney(points[0].value)} hingga ${formatMoney(last.value)}.`;
            const chart = this.el('chartShell');
            if (chart) chart.setAttribute('aria-busy', 'false');
        }

        showChartPoint(index) {
            const point = this.chartModel?.points[index];
            if (!point) return;
            this.chartIndex = index;
            const { top, bottom, width } = this.chartModel;
            const marker = this.el('chartPoints');
            if (marker) marker.innerHTML = `<line class="chart-crosshair" x1="${point.x}" x2="${point.x}" y1="${top}" y2="${bottom}"></line><circle class="chart-point" cx="${point.x}" cy="${point.y}" r="5"></circle>`;
            const tooltip = this.el('chartTooltip');
            if (!tooltip) return;
            this.el('chartTooltipValue').textContent = formatMoney(point.value);
            this.el('chartTooltipLabel').textContent = point.label;
            tooltip.hidden = false;
            // Tooltip di atas titik (atau di bawahnya bila tidak muat), tidak pernah keluar dari area grafik.
            const boxWidth = tooltip.offsetWidth;
            const boxHeight = tooltip.offsetHeight;
            const left = Math.min(Math.max(0, point.x - boxWidth / 2), Math.max(0, width - boxWidth));
            const above = point.y - boxHeight - 14;
            const y = above >= 0 ? above : Math.min(point.y + 14, bottom - boxHeight);
            tooltip.style.transform = `translate(${left}px, ${Math.max(0, y)}px)`;
        }

        /** Tanpa interaksi, hanya titik terbaru yang ditandai. */
        hideChartPoint() {
            this.chartIndex = null;
            const tooltip = this.el('chartTooltip');
            if (tooltip) tooltip.hidden = true;
            const marker = this.el('chartPoints');
            const last = this.chartModel?.points.at(-1);
            if (marker) marker.innerHTML = last ? `<circle class="chart-point" cx="${last.x}" cy="${last.y}" r="5"></circle>` : '';
        }

        /** Menampilkan snapshot yang baru disimpan beserta riwayat dan grafiknya. */
        async showSaved(brand, data) {
            this.renderLatest(data);
            this.renderSourceStatus(brand, data);
            this.renderComparison();
            this.historyPage = 0;
            this.setHistoryLoading();
            await Promise.all([
                this.loadHistory({ version: this.selectionVersion }).catch(() => null),
                this.loadTrend({ version: this.selectionVersion })
            ]);
        }

        async refreshSelected() {
            const button = this.el('refreshButton');
            const label = button?.querySelector('span');
            const idleLabel = label?.textContent || 'Perbarui harga';
            const brand = this.selectedBrand;
            const version = this.selectionVersion;
            if (button) {
                button.disabled = true;
                button.classList.add('refreshing');
            }
            if (label) label.textContent = 'Memperbarui…';
            try {
                const data = await this.requestJson(`${this.refreshEndpoint}?brand=${encodeURIComponent(brand)}`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        ...this.csrfHeaders()
                    }
                });
                if (!data?.quote) throw new Error('Respons sinkronisasi tidak lengkap.');
                this.latestByBrand[brand] = data;
                if (brand === this.selectedBrand) {
                    await this.showSaved(brand, data);
                }
                if (data.fallback) {
                    this.showToast(`Sumber ${BRAND_NAMES[brand]} belum dapat dihubungi. Salinan terakhir tetap ditampilkan.`, 'warning');
                    this.announce('Sinkronisasi belum menghasilkan data baru; salinan terakhir tetap ditampilkan.');
                } else {
                    this.showToast(`Data ${BRAND_NAMES[brand]} berhasil disinkronkan.`);
                }
            } catch (error) {
                if (brand === this.selectedBrand && version === this.selectionVersion) {
                    this.renderSourceError(brand, error.message);
                    this.renderComparison();
                }
                this.showToast(error.message || 'Sinkronisasi data gagal.', 'error');
                this.announce('Sinkronisasi data gagal.');
            } finally {
                if (button) {
                    button.disabled = false;
                    button.classList.remove('refreshing');
                }
                if (label) label.textContent = idleLabel;
            }
        }

        setExportEnabled(enabled) {
            ['exportExcelButton', 'exportCsvButton'].forEach(id => {
                const button = this.el(id);
                if (button) button.disabled = !enabled;
            });
        }

        exportFile(format) {
            const data = this.latestByBrand[this.selectedBrand];
            const content = format === 'Excel' ? buildExcel(data) : buildCsv(data);
            if (!content || !this.window || typeof Blob === 'undefined') {
                this.showToast(`File ${format} belum dapat dibuat.`, 'error');
                return;
            }
            const [extension, body, type] = format === 'Excel'
                ? ['xlsx', content, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
                : ['csv', `\uFEFF${content}`, 'text/csv;charset=utf-8'];
            const url = this.window.URL.createObjectURL(new Blob([body], { type }));
            const anchor = this.document.createElement('a');
            anchor.href = url;
            anchor.download = `harga-emas-${this.selectedBrand.toLowerCase().replace(/_/g, '-')}-${data.quote.sellPublishedDate || 'terkini'}.${extension}`;
            this.document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            this.window.URL.revokeObjectURL(url);
            this.showToast(`File ${format} ${BRAND_NAMES[this.selectedBrand]} berhasil disiapkan.`);
        }

        showToast(message, type = 'success') {
            const region = this.el('toastRegion');
            if (!region) return;
            const toast = this.document.createElement('div');
            toast.className = `toast ${type}`;
            toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
            toast.textContent = message;
            region.appendChild(toast);
            const remove = () => toast.remove();
            if (this.window?.setTimeout) this.window.setTimeout(remove, 4500);
        }

        announce(message) {
            const region = this.el('liveRegion');
            if (!region) return;
            region.textContent = '';
            if (this.window?.setTimeout) this.window.setTimeout(() => { region.textContent = message; }, 20);
            else region.textContent = message;
        }
    }

    const exported = {
        OfficialGoldDashboard,
        normalizeBrand,
        formatMoney,
        formatWeight,
        formatAmount,
        formatDate,
        formatDateTime,
        oneGram,
        retailPrice,
        buybackPrice,
        priceSpread,
        priceChange,
        niceScale,
        formatAxisValue,
        buildCsv,
        buildExcel,
        statusText,
        escapeHtml
    };

    const isCommonJs = typeof module !== 'undefined' && module.exports;
    if (isCommonJs) module.exports = exported;
    if (!isCommonJs && typeof window !== 'undefined' && typeof document !== 'undefined') {
        window.OfficialGoldDashboard = OfficialGoldDashboard;
        window.officialGoldHelpers = exported;
        document.addEventListener('DOMContentLoaded', () => {
            new OfficialGoldDashboard().init();
        }, { once: true });
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);

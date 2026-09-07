(function (globalScope) {
    'use strict';

    const BRAND_NAMES = Object.freeze({ ANTAM: 'Antam', UBS: 'UBS' });
    const HISTORY_SIZE = 10;

    function normalizeBrand(value) {
        const brand = String(value || '').trim().toUpperCase();
        return brand === 'UBS' ? 'UBS' : 'ANTAM';
    }

    function numberValue(value) {
        if (value === null || value === undefined || value === '') return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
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

    function compactMoney(value) {
        const amount = numberValue(value);
        if (amount === null) return '—';
        if (amount >= 1_000_000_000) return `Rp${(amount / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`;
        if (amount >= 1_000_000) return `Rp${(amount / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
        if (amount >= 1_000) return `Rp${(amount / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
        return formatMoney(amount);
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
        const price = oneGram(quote);
        if (!price) return null;
        if (normalizeBrand(quote?.brand) === 'ANTAM') {
            return numberValue(price.sellPriceWithTax) ?? numberValue(price.sellPrice);
        }
        return numberValue(price.sellPrice);
    }

    function buybackPrice(quote) {
        const price = oneGram(quote);
        return numberValue(price?.buybackPrice) ?? numberValue(quote?.buybackPricePerGram);
    }

    function csvCell(value) {
        return `"${String(value ?? '').replace(/"/g, '""')}"`;
    }

    function buildCsv(response) {
        const quote = response?.quote;
        if (!quote) return '';
        const brand = normalizeBrand(quote.brand);
        const rows = [
            ['Merek', BRAND_NAMES[brand]],
            ['Sumber', quote.sourceName || ''],
            ['Seri produk', quote.productSeries || ''],
            ['Lokasi', quote.location || ''],
            ['Publikasi harga beli pelanggan', quote.sellPublishedDate || ''],
            ['Publikasi buyback', quote.buybackPublishedAt || quote.buybackPublishedDate || ''],
            ['Buyback per gram (IDR)', brand === 'ANTAM' ? (quote.buybackPricePerGram ?? '') : ''],
            ['Diambil pada', response.fetchedAt || ''],
            ['Status', response.fallback ? 'Salinan terakhir' : response.cached ? 'Cache aktif' : 'Terhubung'],
            [],
            brand === 'ANTAM'
                ? ['Berat (gram)', 'Harga dasar (IDR)', 'Harga termasuk pajak (IDR)']
                : ['Berat (gram)', 'Harga beli pelanggan (IDR)', 'Buyback (IDR)']
        ];

        (quote.prices || []).forEach(price => {
            if (brand === 'ANTAM') {
                rows.push([price.weightGrams, price.sellPrice, price.sellPriceWithTax]);
            } else {
                rows.push([price.weightGrams, price.sellPrice, price.buybackPrice]);
            }
        });
        return rows.map(row => row.map(csvCell).join(',')).join('\r\n');
    }

    class OfficialGoldDashboard {
        constructor(options = {}) {
            this.document = options.document || (typeof document !== 'undefined' ? document : null);
            this.window = options.window || (typeof window !== 'undefined' ? window : null);
            this.fetchImpl = options.fetch || (typeof fetch !== 'undefined' ? fetch.bind(globalScope) : null);
            this.latestEndpoint = options.latestEndpoint || '/gold-price/latest';
            this.historyEndpoint = options.historyEndpoint || '/gold-price/history';
            this.refreshEndpoint = options.refreshEndpoint || '/admin/api/gold-price/refresh';
            this.latestByBrand = { ANTAM: null, UBS: null };
            this.selectedBrand = 'ANTAM';
            this.historyPage = 0;
            this.historyState = null;
            this.selectionVersion = 0;
            this.historyRequestId = 0;
            this.selectedControllers = [];
            this.activeHistoryController = null;
            this.backgroundControllers = { ANTAM: null, UBS: null };
            this.sourceErrors = { ANTAM: null, UBS: null };
            this.mobileQuery = null;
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
            this.bindEvents();
            this.setupResponsiveNavigation();
            this.updateBrandTabs();
            this.loadSelection();
            this.loadOtherBrand();
            return this;
        }

        bindEvents() {
            this.document.querySelectorAll('[data-brand]').forEach(tab => {
                tab.addEventListener('click', () => this.selectBrand(tab.dataset.brand));
                tab.addEventListener('keydown', event => {
                    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                    event.preventDefault();
                    const nextBrand = this.selectedBrand === 'ANTAM' ? 'UBS' : 'ANTAM';
                    this.selectBrand(nextBrand, true);
                });
            });
            this.el('refreshButton')?.addEventListener('click', () => this.refreshSelected());
            this.el('exportCsvButton')?.addEventListener('click', () => this.exportCsv());
            this.el('retryLatestButton')?.addEventListener('click', () => this.loadSelection());
            this.el('retryHistoryButton')?.addEventListener('click', () => this.loadHistory());
            this.el('previousHistoryButton')?.addEventListener('click', () => this.changeHistoryPage(-1));
            this.el('nextHistoryButton')?.addEventListener('click', () => this.changeHistoryPage(1));
            this.el('menuToggle')?.addEventListener('click', () => this.setMenuOpen(!this.document.body.classList.contains('menu-open')));
            this.el('sidebarScrim')?.addEventListener('click', () => this.setMenuOpen(false, true));
            this.document.querySelectorAll('.sidebar-nav a').forEach(link => {
                link.addEventListener('click', () => this.setMenuOpen(false, true));
            });
            this.document.addEventListener('keydown', event => {
                if (event.key === 'Escape' && this.document.body.classList.contains('menu-open')) this.setMenuOpen(false, true);
            });
        }

        setupResponsiveNavigation() {
            if (!this.window?.matchMedia) return;
            this.mobileQuery = this.window.matchMedia('(max-width: 1024px)');
            const sync = () => {
                const sidebar = this.el('sidebar');
                const main = this.el('mainContent');
                if (!sidebar) return;
                if (this.mobileQuery.matches) {
                    const open = this.document.body.classList.contains('menu-open');
                    sidebar.inert = !open;
                    if (main) main.inert = open;
                } else {
                    this.document.body.classList.remove('menu-open');
                    sidebar.inert = false;
                    if (main) main.inert = false;
                    const button = this.el('menuToggle');
                    if (button) {
                        button.setAttribute('aria-expanded', 'false');
                        button.setAttribute('aria-label', 'Buka menu');
                    }
                }
            };
            if (typeof this.mobileQuery.addEventListener === 'function') {
                this.mobileQuery.addEventListener('change', sync);
            }
            sync();
        }

        setMenuOpen(open, restoreFocus = false) {
            if (this.mobileQuery && !this.mobileQuery.matches) open = false;
            this.document.body.classList.toggle('menu-open', open);
            const sidebar = this.el('sidebar');
            if (sidebar && this.mobileQuery?.matches) sidebar.inert = !open;
            const main = this.el('mainContent');
            if (main && this.mobileQuery?.matches) main.inert = open;
            const button = this.el('menuToggle');
            if (button) {
                button.setAttribute('aria-expanded', String(open));
                button.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
                if (!open && restoreFocus) button.focus();
            }
            if (open && sidebar && this.window?.setTimeout) {
                this.window.setTimeout(() => sidebar.querySelector('a')?.focus(), 0);
            }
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
            this.loadOtherBrand();
        }

        updateBrandTabs() {
            ['ANTAM', 'UBS'].forEach(brand => {
                const tab = this.el(`tab${brand}`);
                if (!tab) return;
                const active = brand === this.selectedBrand;
                tab.setAttribute('aria-selected', String(active));
                tab.tabIndex = active ? 0 : -1;
            });
            const panel = this.el('brandPanel');
            if (panel) panel.setAttribute('aria-labelledby', `tab${this.selectedBrand}`);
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
            await this.loadHistory({ version, signal: historyController.signal }).catch(error => {
                if (error.name !== 'AbortError') return null;
                return null;
            });
        }

        async loadOtherBrand() {
            const brand = this.selectedBrand === 'ANTAM' ? 'UBS' : 'ANTAM';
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

        async loadLatest(brand, options = {}) {
            const normalized = normalizeBrand(brand);
            try {
                const data = await this.requestJson(`${this.latestEndpoint}?brand=${encodeURIComponent(normalized)}`, {
                    signal: options.signal
                });
                if (!data?.quote) throw new Error('Struktur data harga resmi tidak lengkap.');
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
                summary.innerHTML = Array.from({ length: 3 }, () => '<article class="summary-card"><span class="skeleton skeleton-label"></span><span class="skeleton skeleton-value"></span><span class="skeleton skeleton-note"></span></article>').join('');
            }
            const body = this.el('denominationBody');
            if (body) body.innerHTML = '<tr><td colspan="3"><div class="table-loading"><span class="spinner" aria-hidden="true"></span>Memuat harga resmi…</div></td></tr>';
            const head = this.el('denominationHead');
            if (head) head.innerHTML = this.selectedBrand === 'ANTAM'
                ? '<tr><th scope="col">Berat</th><th scope="col">Harga dasar</th><th scope="col">Harga + pajak</th></tr>'
                : '<tr><th scope="col">Berat</th><th scope="col">Harga beli pelanggan</th><th scope="col">Buyback</th></tr>';
            const subtitle = this.el('denominationSubtitle');
            if (subtitle) subtitle.textContent = 'Memuat nilai dari sumber resmi…';
            const count = this.el('denominationCount');
            if (count) count.textContent = '— pecahan';
            const metadata = this.el('sourceMetadata');
            if (metadata) metadata.innerHTML = Array.from({ length: 4 }, () => '<div><dt><span class="skeleton skeleton-meta"></span></dt><dd><span class="skeleton skeleton-meta"></span></dd></div>').join('');
            const links = this.el('sourceLinks');
            if (links) links.innerHTML = '';
            const button = this.el('exportCsvButton');
            if (button) button.disabled = true;
        }

        renderLatest(data) {
            const quote = data.quote;
            const brand = normalizeBrand(quote.brand);
            const panel = this.el('brandPanel');
            if (panel) panel.setAttribute('aria-busy', 'false');
            const error = this.el('latestError');
            if (error) error.hidden = true;
            this.renderNotice(data);
            this.renderSummary(quote);
            this.renderDenominations(quote);
            this.renderMetadata(data);
            const exportButton = this.el('exportCsvButton');
            if (exportButton) exportButton.disabled = false;
            this.announce(`Harga resmi ${BRAND_NAMES[brand]} berhasil ditampilkan.`);
        }

        renderNotice(data) {
            const notice = this.el('dataNotice');
            const text = this.el('dataNoticeText');
            if (!notice || !text) return;
            const message = data.fallback
                ? (data.warning || 'Sumber resmi sedang tidak tersedia. Salinan data terakhir sedang ditampilkan.')
                : data.cached
                    ? 'Data ditampilkan dari cache agar akses lebih cepat. Waktu pengambilan asli tetap tercantum.'
                    : data.warning;
            notice.hidden = !message;
            text.textContent = message || '';
        }

        renderSummary(quote) {
            const brand = normalizeBrand(quote.brand);
            const gram = oneGram(quote);
            let cards;
            if (brand === 'ANTAM') {
                cards = [
                    ['Harga dasar 1 gram', gram?.sellPrice, 'Sebelum komponen pajak', true],
                    ['Harga 1 gram + pajak', gram?.sellPriceWithTax, quote.taxLabel || 'Mengikuti tabel resmi', false],
                    ['Buyback per gram', quote.buybackPricePerGram, `Publikasi ${formatDate(quote.buybackPublishedDate)}`, false]
                ];
            } else {
                cards = [
                    ['Harga beli pelanggan 1 gram', gram?.sellPrice, 'Sesuai tabel UBS Lifestyle', true],
                    ['Buyback 1 gram', gram?.buybackPrice, `Publikasi ${formatDate(quote.buybackPublishedDate)}`, false],
                    ['Pecahan tersedia', Array.isArray(quote.prices) ? quote.prices.length : null, quote.productSeries || 'Seri UBS', false, 'pecahan']
                ];
            }
            const container = this.el('summaryCards');
            if (!container) return;
            container.innerHTML = cards.map(([label, value, note, highlight, suffix]) => {
                const displayValue = suffix
                    ? (value === null || value === undefined ? 'Tidak dicantumkan' : `${value} ${suffix}`)
                    : formatMoney(value);
                return `<article class="summary-card${highlight ? ' highlight' : ''}">
                    <span class="summary-label">${escapeHtml(label)}</span>
                    <strong class="summary-value">${escapeHtml(displayValue)}</strong>
                    <span class="summary-note">${escapeHtml(note)}</span>
                </article>`;
            }).join('');
        }

        renderDenominations(quote) {
            const brand = normalizeBrand(quote.brand);
            const head = this.el('denominationHead');
            const body = this.el('denominationBody');
            const count = this.el('denominationCount');
            const caption = this.el('denominationCaption');
            const subtitle = this.el('denominationSubtitle');
            const prices = Array.isArray(quote.prices) ? quote.prices : [];
            if (count) count.textContent = `${prices.length} pecahan`;
            if (caption) caption.textContent = `Daftar harga resmi ${BRAND_NAMES[brand]} per pecahan`;

            if (brand === 'ANTAM') {
                if (head) head.innerHTML = '<tr><th scope="col">Berat</th><th scope="col">Harga dasar</th><th scope="col">Harga + pajak</th></tr>';
                if (subtitle) subtitle.textContent = quote.taxLabel || 'Harga dasar dan harga setelah pajak sesuai publikasi.';
                if (body) body.innerHTML = prices.length ? prices.map(price => `<tr>
                    <td data-label="Berat"><span class="weight-value">${escapeHtml(formatWeight(price.weightGrams))}</span></td>
                    <td class="price-cell" data-label="Harga dasar">${escapeHtml(formatMoney(price.sellPrice))}</td>
                    <td class="price-cell" data-label="Harga + pajak">${escapeHtml(formatMoney(price.sellPriceWithTax))}</td>
                </tr>`).join('') : this.emptyTableRow(3, 'Belum ada pecahan Antam yang dapat ditampilkan.');
            } else {
                if (head) head.innerHTML = '<tr><th scope="col">Berat</th><th scope="col">Harga beli pelanggan</th><th scope="col">Buyback</th></tr>';
                if (subtitle) subtitle.textContent = 'Harga beli pelanggan dan buyback sesuai publikasi UBS Lifestyle.';
                if (body) body.innerHTML = prices.length ? prices.map(price => `<tr>
                    <td data-label="Berat"><span class="weight-value">${escapeHtml(formatWeight(price.weightGrams))}</span></td>
                    <td class="price-cell" data-label="Harga beli pelanggan">${escapeHtml(formatMoney(price.sellPrice))}</td>
                    <td class="price-cell" data-label="Buyback">${escapeHtml(formatMoney(price.buybackPrice))}</td>
                </tr>`).join('') : this.emptyTableRow(3, 'Belum ada pecahan UBS yang dapat ditampilkan.');
            }
        }

        emptyTableRow(columns, message) {
            return `<tr><td colspan="${columns}"><div class="empty-state">${escapeHtml(message)}</div></td></tr>`;
        }

        renderMetadata(data) {
            const quote = data.quote;
            const buybackPublished = quote.buybackPublishedAt
                ? formatDateTime(quote.buybackPublishedAt)
                : formatDate(quote.buybackPublishedDate);
            const entries = [
                ['Sumber', quote.sourceName || 'Tidak dicantumkan'],
                ['Produk', quote.productSeries || 'Tidak dicantumkan'],
                ['Lokasi', quote.location || 'Tidak dicantumkan'],
                ['Kadar', quote.purity ? `${quote.purity} • ${quote.currency || 'IDR'}` : (quote.currency || 'Tidak dicantumkan')],
                ['Publikasi harga beli pelanggan', formatDate(quote.sellPublishedDate)],
                ['Publikasi buyback', buybackPublished],
                ['Ketentuan pajak', quote.taxLabel || 'Tidak dicantumkan'],
                ['Terakhir diambil', formatDateTime(data.fetchedAt)]
            ];
            const list = this.el('sourceMetadata');
            if (list) list.innerHTML = entries.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
            const links = this.el('sourceLinks');
            if (links) {
                const urls = (quote.sourceUrls || []).map(this.safeUrl).filter(Boolean);
                links.innerHTML = urls.map((url, index) => `<a class="source-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Buka sumber${urls.length > 1 ? ` ${index + 1}` : ''} <span aria-hidden="true">↗</span></a>`).join('');
            }
        }

        safeUrl(value) {
            try {
                const url = new URL(value);
                return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
            } catch (_) {
                return null;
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
            if (summary) summary.innerHTML = '';
            const body = this.el('denominationBody');
            if (body) body.innerHTML = this.emptyTableRow(3, 'Data harga belum tersedia.');
            const subtitle = this.el('denominationSubtitle');
            if (subtitle) subtitle.textContent = `Data ${BRAND_NAMES[this.selectedBrand]} belum tersedia.`;
            const count = this.el('denominationCount');
            if (count) count.textContent = '— pecahan';
            const metadata = this.el('sourceMetadata');
            if (metadata) metadata.innerHTML = '<div><dt>Status</dt><dd>Data sumber belum tersedia</dd></div>';
            const links = this.el('sourceLinks');
            if (links) links.innerHTML = '';
            const button = this.el('exportCsvButton');
            if (button) button.disabled = true;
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
            const status = data.fallback ? 'Salinan terakhir' : data.cached ? 'Cache aktif' : 'Terhubung';
            const badgeClass = data.fallback ? 'warning' : data.cached ? 'info' : 'success';
            const sourceName = data.quote?.sourceName || `${BRAND_NAMES[brand]} resmi`;
            card.classList.remove('is-loading');
            card.dataset.state = state;
            card.innerHTML = `<span class="source-monogram ${brand.toLowerCase()}" aria-hidden="true">${brand.charAt(0)}</span>
                <span class="source-status-copy"><strong>${escapeHtml(sourceName)}</strong><small>Diambil ${escapeHtml(formatDateTime(data.fetchedAt))}</small></span>
                <span class="status-badge ${badgeClass}">${escapeHtml(status)}</span>`;
            this.updateAggregateSourceStatus();
        }

        renderSourceError(brand, message) {
            const card = this.el(`sourceStatus${brand}`);
            this.sourceErrors[brand] = message || 'Sumber belum dapat dihubungi';
            if (!card) {
                this.updateAggregateSourceStatus();
                return;
            }
            card.classList.remove('is-loading');
            card.dataset.state = 'error';
            card.innerHTML = `<span class="source-monogram ${brand.toLowerCase()}" aria-hidden="true">${brand.charAt(0)}</span>
                <span class="source-status-copy"><strong>${escapeHtml(BRAND_NAMES[brand])}</strong><small>${escapeHtml(message || 'Sumber belum dapat dihubungi')}</small></span>
                <span class="status-badge danger">Bermasalah</span>`;
            this.updateAggregateSourceStatus();
        }

        updateAggregateSourceStatus() {
            const status = this.el('sidebarSourceStatus');
            const title = this.el('sidebarSourceStatusTitle');
            const text = this.el('sidebarSourceStatusText');
            if (!status || !title || !text) return;

            const brands = ['ANTAM', 'UBS'];
            const failed = brands.filter(brand => this.sourceErrors[brand]);
            const fallback = brands.filter(brand => this.latestByBrand[brand]?.fallback);
            const available = brands.filter(brand => this.latestByBrand[brand]?.quote);
            if (failed.length) {
                status.dataset.state = 'error';
                title.textContent = 'Sumber bermasalah';
                text.textContent = `${failed.map(brand => BRAND_NAMES[brand]).join(' dan ')} belum dapat diperiksa.`;
            } else if (fallback.length) {
                status.dataset.state = 'fallback';
                title.textContent = 'Memakai salinan terakhir';
                text.textContent = `${fallback.map(brand => BRAND_NAMES[brand]).join(' dan ')} belum menghasilkan pembaruan.`;
            } else if (available.length === brands.length) {
                status.dataset.state = 'available';
                title.textContent = 'Sumber tersedia';
                text.textContent = 'Data Antam dan UBS telah dimuat.';
            } else {
                status.dataset.state = 'loading';
                title.textContent = 'Memeriksa sumber';
                text.textContent = available.length
                    ? `${BRAND_NAMES[available[0]]} tersedia; menunggu sumber lainnya.`
                    : 'Antam Logam Mulia & UBS Lifestyle';
            }
        }

        renderComparison() {
            const container = this.el('comparisonGrid');
            if (!container) return;
            const available = ['ANTAM', 'UBS'].filter(brand => this.latestByBrand[brand]?.quote);
            if (!available.length) {
                container.setAttribute('aria-busy', 'true');
                container.innerHTML = '<div class="comparison-loading"><span class="spinner" aria-hidden="true"></span>Menyiapkan perbandingan…</div>';
                return;
            }
            container.setAttribute('aria-busy', 'false');
            const sellValues = available.map(brand => retailPrice(this.latestByBrand[brand].quote)).filter(Number.isFinite);
            const buybackValues = available.map(brand => buybackPrice(this.latestByBrand[brand].quote)).filter(Number.isFinite);
            const maxSell = sellValues.length ? Math.max(...sellValues) : 0;
            const maxBuyback = buybackValues.length ? Math.max(...buybackValues) : 0;

            container.innerHTML = ['ANTAM', 'UBS'].map(brand => {
                const data = this.latestByBrand[brand];
                const sourceError = this.sourceErrors[brand];
                if (!data?.quote) {
                    return `<article class="comparison-card" data-brand="${brand}">
                        <div class="comparison-card-header"><strong>${BRAND_NAMES[brand]}</strong><span class="status-badge ${sourceError ? 'danger' : 'neutral'}">${sourceError ? 'Bermasalah' : 'Belum tersedia'}</span></div>
                        <p class="comparison-basis">${escapeHtml(sourceError || 'Data sumber ini belum dapat dimuat.')}</p>
                    </article>`;
                }
                const quote = data.quote;
                const sell = retailPrice(quote);
                const buyback = buybackPrice(quote);
                const sellWidth = sell !== null && maxSell ? Math.max(5, (sell / maxSell) * 100) : 0;
                const buybackWidth = buyback !== null && maxBuyback ? Math.max(5, (buyback / maxBuyback) * 100) : 0;
                const basis = brand === 'ANTAM'
                    ? (oneGram(quote)?.sellPriceWithTax !== null && oneGram(quote)?.sellPriceWithTax !== undefined
                        ? `Harga beli pelanggan memakai nilai termasuk pajak: ${quote.taxLabel || 'sesuai tabel resmi'}.`
                        : 'Harga beli pelanggan memakai harga dasar yang dipublikasikan Antam.')
                    : 'Harga beli pelanggan memakai kolom Harga Beli; rincian pajak tidak dicantumkan oleh sumber.';
                const badge = sourceError
                    ? ['Bermasalah', 'danger']
                    : data.fallback ? ['Salinan terakhir', 'warning'] : data.cached ? ['Cache aktif', 'info'] : ['Terhubung', 'success'];
                const basisText = sourceError
                    ? `${basis} Pembaruan terakhir gagal diperiksa; nilai tersimpan sebelumnya tetap ditampilkan.`
                    : basis;
                return `<article class="comparison-card" data-brand="${brand}">
                    <div class="comparison-card-header">
                        <div><strong>${BRAND_NAMES[brand]}</strong><div class="comparison-date">Publikasi ${escapeHtml(formatDate(quote.sellPublishedDate))}</div></div>
                        <span class="status-badge ${badge[1]}">${badge[0]}</span>
                    </div>
                    <div class="comparison-metric">
                        <div class="comparison-metric-label"><span>Harga beli pelanggan 1 g</span></div>
                        <div class="comparison-metric-value"><span>${escapeHtml(formatMoney(sell))}</span></div>
                        <div class="comparison-bar-track" aria-hidden="true"><div class="comparison-bar" style="width:${sellWidth.toFixed(2)}%"></div></div>
                    </div>
                    <div class="comparison-metric">
                        <div class="comparison-metric-label"><span>Buyback 1 g</span></div>
                        <div class="comparison-metric-value"><span>${escapeHtml(formatMoney(buyback))}</span></div>
                        <div class="comparison-bar-track" aria-hidden="true"><div class="comparison-bar" style="width:${buybackWidth.toFixed(2)}%"></div></div>
                    </div>
                    <p class="comparison-basis">${escapeHtml(basisText)}</p>
                </article>`;
            }).join('');
        }

        setHistoryLoading() {
            this.clearChart(`Memuat riwayat ${BRAND_NAMES[this.selectedBrand]}.`, true, 'Memuat…');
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
                    ? content.map(item => this.historyRow(item)).join('')
                    : this.emptyTableRow(6, `Riwayat ${BRAND_NAMES[this.selectedBrand]} akan muncul setelah data pertama tersimpan.`);
            }
            this.renderChart(content);
            this.renderPagination(page, totalPages, total);
        }

        historyRow(item) {
            const quote = item?.quote || {};
            const prices = Array.isArray(quote.prices) ? quote.prices : [];
            const status = item?.fallback ? ['Salinan terakhir', 'warning'] : ['Tersimpan', 'success'];
            const details = prices.length
                ? `<details class="history-detail"><summary>Detail</summary><ul class="history-denominations">${prices.map(price => `<li><span>${escapeHtml(formatWeight(price.weightGrams))}</span><strong>${escapeHtml(formatMoney(normalizeBrand(quote.brand) === 'ANTAM' ? (price.sellPriceWithTax ?? price.sellPrice) : price.sellPrice))}</strong></li>`).join('')}</ul></details>`
                : '<span class="muted-cell">—</span>';
            return `<tr>
                <td data-label="Diambil">${escapeHtml(formatDateTime(item?.fetchedAt))}</td>
                <td data-label="Publikasi harga">${escapeHtml(formatDate(quote.sellPublishedDate))}</td>
                <td data-label="Harga beli pelanggan 1 g">${escapeHtml(formatMoney(retailPrice(quote)))}</td>
                <td data-label="Buyback 1 g">${escapeHtml(formatMoney(buybackPrice(quote)))}</td>
                <td data-label="Status"><span class="status-badge ${status[1]}">${status[0]}</span></td>
                <td data-label="Rincian">${details}</td>
            </tr>`;
        }

        renderHistoryError(message) {
            const chart = this.el('chartShell');
            if (chart) chart.setAttribute('aria-busy', 'false');
            const error = this.el('historyError');
            const text = this.el('historyErrorText');
            if (error) error.hidden = false;
            if (text) text.textContent = message || 'Riwayat belum dapat dimuat.';
            const body = this.el('historyBody');
            if (body) body.innerHTML = this.emptyTableRow(6, 'Riwayat belum dapat ditampilkan. Data terbaru di atas tetap dapat digunakan.');
            this.clearChart('Riwayat harga belum tersedia.');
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
            this.setHistoryLoading();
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
            const chart = this.el('chartShell');
            if (chart) chart.setAttribute('aria-busy', String(busy));
            const grid = this.el('chartGrid');
            const area = this.el('chartArea');
            const line = this.el('chartLine');
            const points = this.el('chartPoints');
            if (grid) grid.innerHTML = '';
            if (area) area.setAttribute('d', '');
            if (line) line.setAttribute('d', '');
            if (points) points.innerHTML = '';
            const range = this.el('chartRange');
            if (range) range.textContent = rangeLabel;
            const desc = this.el('trendChartDescription');
            if (desc) desc.textContent = description;
        }

        renderChart(content) {
            const points = content
                .map(item => ({
                    value: retailPrice(item?.quote),
                    date: item?.fetchedAt,
                    label: formatDateTime(item?.fetchedAt)
                }))
                .filter(point => Number.isFinite(point.value) && point.date)
                .reverse();
            if (!points.length) {
                this.clearChart('Belum ada titik riwayat harga untuk ditampilkan.');
                return;
            }

            const width = 760;
            const height = 260;
            const pad = { top: 22, right: 18, bottom: 28, left: 64 };
            const values = points.map(point => point.value);
            const rawMin = Math.min(...values);
            const rawMax = Math.max(...values);
            const spread = rawMax - rawMin;
            const rangePad = spread > 0 ? spread * .18 : Math.max(rawMax * .015, 1);
            const min = Math.max(0, rawMin - rangePad);
            const max = rawMax + rangePad;
            const plotWidth = width - pad.left - pad.right;
            const plotHeight = height - pad.top - pad.bottom;
            const x = index => points.length === 1 ? pad.left + plotWidth / 2 : pad.left + (index / (points.length - 1)) * plotWidth;
            const y = value => pad.top + ((max - value) / (max - min)) * plotHeight;
            const coordinates = points.map((point, index) => [x(index), y(point.value)]);
            const linePath = coordinates.map(([px, py], index) => `${index ? 'L' : 'M'} ${px.toFixed(2)} ${py.toFixed(2)}`).join(' ');
            const areaPath = `${linePath} L ${coordinates[coordinates.length - 1][0].toFixed(2)} ${(pad.top + plotHeight).toFixed(2)} L ${coordinates[0][0].toFixed(2)} ${(pad.top + plotHeight).toFixed(2)} Z`;

            const grid = this.el('chartGrid');
            if (grid) {
                let gridMarkup = '<defs><linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3b82f6" stop-opacity=".28"/><stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/></linearGradient></defs>';
                for (let index = 0; index < 4; index += 1) {
                    const gy = pad.top + (index / 3) * plotHeight;
                    const labelValue = max - (index / 3) * (max - min);
                    gridMarkup += `<line class="chart-grid-line" x1="${pad.left}" y1="${gy.toFixed(2)}" x2="${width - pad.right}" y2="${gy.toFixed(2)}"></line>`;
                    gridMarkup += `<text class="chart-grid-label" x="2" y="${(gy + 3).toFixed(2)}">${escapeHtml(compactMoney(labelValue))}</text>`;
                }
                gridMarkup += `<text class="chart-grid-label" x="${pad.left}" y="${height - 7}">${escapeHtml(formatShortDate(points[0].date))}</text>`;
                gridMarkup += `<text class="chart-grid-label" text-anchor="end" x="${width - pad.right}" y="${height - 7}">${escapeHtml(formatShortDate(points[points.length - 1].date))}</text>`;
                grid.innerHTML = gridMarkup;
            }
            this.el('chartArea')?.setAttribute('d', areaPath);
            this.el('chartLine')?.setAttribute('d', linePath);
            const pointGroup = this.el('chartPoints');
            if (pointGroup) pointGroup.innerHTML = coordinates.map(([px, py], index) => `<circle class="chart-point" cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="4"><title>${escapeHtml(`${points[index].label}: ${formatMoney(points[index].value)}`)}</title></circle>`).join('');
            const range = this.el('chartRange');
            if (range) range.textContent = `${compactMoney(rawMin)} – ${compactMoney(rawMax)}`;
            const desc = this.el('trendChartDescription');
            if (desc) desc.textContent = `${points.length} titik riwayat, dari ${formatMoney(points[0].value)} hingga ${formatMoney(points[points.length - 1].value)}.`;
            const chart = this.el('chartShell');
            if (chart) chart.setAttribute('aria-busy', 'false');
        }

        async refreshSelected() {
            const button = this.el('refreshButton');
            const label = button?.querySelector('span');
            const brand = this.selectedBrand;
            const version = this.selectionVersion;
            if (button) {
                button.disabled = true;
                button.classList.add('refreshing');
            }
            if (label) label.textContent = 'Menyinkronkan…';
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
                    this.renderLatest(data);
                    this.renderSourceStatus(brand, data);
                    this.renderComparison();
                    this.historyPage = 0;
                    this.setHistoryLoading();
                    await this.loadHistory({ version: this.selectionVersion }).catch(() => null);
                }
                if (data.fallback) {
                    this.showToast(`Sumber ${BRAND_NAMES[brand]} belum dapat dihubungi. Salinan terakhir tetap ditampilkan.`, 'warning');
                    this.announce('Sinkronisasi belum menghasilkan data baru; salinan terakhir tetap ditampilkan.');
                } else {
                    this.showToast(`Data resmi ${BRAND_NAMES[brand]} berhasil disinkronkan.`);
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
                if (label) label.textContent = 'Sinkronkan data';
            }
        }

        exportCsv() {
            const data = this.latestByBrand[this.selectedBrand];
            const csv = buildCsv(data);
            if (!csv || !this.window || typeof Blob === 'undefined') {
                this.showToast('Data untuk CSV belum tersedia.', 'error');
                return;
            }
            const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
            const url = this.window.URL.createObjectURL(blob);
            const anchor = this.document.createElement('a');
            anchor.href = url;
            anchor.download = `harga-resmi-${this.selectedBrand.toLowerCase()}-${data.quote.sellPublishedDate || 'terkini'}.csv`;
            this.document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            this.window.URL.revokeObjectURL(url);
            this.showToast(`CSV ${BRAND_NAMES[this.selectedBrand]} berhasil disiapkan.`);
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
        formatDate,
        formatDateTime,
        oneGram,
        retailPrice,
        buybackPrice,
        buildCsv,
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

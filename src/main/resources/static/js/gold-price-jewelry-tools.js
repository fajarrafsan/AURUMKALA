(function (globalScope) {
    'use strict';

    const latestUrl = '/gold-price/jewelry/buyback/latest';
    const publicationsUrl = '/gold-price/jewelry/buyback/publications';
    const notificationNotes = {
        default: 'Target tersimpan di browser ini.',
        granted: 'Notifikasi browser aktif selama dashboard terbuka, juga saat Anda membuka tab lain.',
        denied: 'Notifikasi diblokir di pengaturan browser. Target tetap diperiksa dan hasilnya tampil di sini.',
        unsupported: 'Browser ini tidak mendukung notifikasi. Hasil target tampil di halaman ini.'
    };
    const weightHelp = 'Masukkan berat lebih dari 0, misalnya 2,5 gram.';
    const weightSeparatorHelp = 'Tulis tanpa titik ribuan (1000) atau pakai koma untuk desimal (2,5).';

    class JewelryBuybackTools {
        static attach(dashboard) {
            if (!globalScope.goldPriceJewelry || !dashboard.el('jewelryTools')) return null;
            return new JewelryBuybackTools(dashboard);
        }

        constructor(dashboard) {
            this.dashboard = dashboard;
            this.document = dashboard.document;
            this.window = dashboard.window;
            this.logic = globalScope.goldPriceJewelry;
            this.format = globalScope.officialGoldHelpers;
            this.calculatorKarat = dashboard.el('jewelryCalculatorKarat');
            this.weight = dashboard.el('jewelryWeight');
            this.targetKarat = dashboard.el('jewelryTargetKarat');
            this.targetPrice = dashboard.el('jewelryTargetPrice');
            this.saveButton = dashboard.el('saveJewelryTarget');
            this.targets = [];
            this.rateChoices = '';
            this.loadTargets();

            this.calculatorKarat.addEventListener('change', () => {
                this.renderEstimate();
                this.announceEstimate();
            });
            this.weight.addEventListener('input', () => {
                this.renderEstimate({ typing: true });
                this.announceEstimate();
            });
            this.weight.addEventListener('change', () => this.renderEstimate());
            this.targetPrice.addEventListener('input', () => this.markTargetPrice(false));
            dashboard.el('jewelryTargetForm').addEventListener('submit', event => {
                event.preventDefault();
                void this.saveTarget();
            });
            dashboard.el('jewelryNotificationButton').addEventListener('click', () => void this.requestNotifications());
            this.window.addEventListener('storage', event => {
                if (event.key !== null && event.key !== this.logic.TARGET_STORAGE_KEY) return;
                this.loadTargets();
                this.renderTargetControls();
                this.syncTargets();
            });
            this.document.addEventListener('visibilitychange', () => {
                if (this.document.hidden) return;
                this.renderPermission();
                this.dashboard.loadJewelry();
                this.syncTargets();
            });
            this.window.setInterval(() => this.syncTargets(), this.logic.POLL_INTERVAL);
            this.renderPermission();
            this.renderVisibility();
            this.syncTargets();
        }

        /** Formulir baru tampil setelah ada harga; target yang tersimpan tetap terlihat walau harga gagal dimuat. */
        renderVisibility() {
            this.dashboard.el('jewelryTools').hidden = !this.quote && !this.targets.length;
        }

        setQuote(data) {
            const changed = this.quote?.snapshotId !== data.snapshotId;
            this.quote = data;
            const karats = data.quote.prices.map(price => price.karat).reverse();
            if (karats.join(',') !== this.rateChoices) {
                for (const select of [this.calculatorKarat, this.targetKarat]) {
                    const selected = select.value;
                    select.replaceChildren(...karats.map(karat => new this.window.Option(karat, karat)));
                    select.value = karats.includes(selected) ? selected : karats.includes('22K') ? '22K' : karats[0];
                }
                this.rateChoices = karats.join(',');
            }
            this.calculatorKarat.disabled = false;
            this.weight.disabled = false;
            this.renderVisibility();
            this.renderEstimate();
            this.renderTargetControls();
            if (changed) this.syncTargets();
        }

        renderEstimate({ typing = false } = {}) {
            const rate = this.quote?.quote.prices.find(price => price.karat === this.calculatorKarat.value);
            const text = this.weight.value.trim();
            // "1.000" bisa berarti 1000 atau 1; kolom target memakai titik sebagai ribuan, jadi jangan menebak.
            const ambiguous = /^\d{1,3}(?:\.\d{3})+$/.test(text);
            const amount = rate && !ambiguous ? this.logic.estimateBuyback(rate.buybackPricePerGram, text) || null : null;
            const incomplete = typing && /^0*[.,]?0*$/.test(text);
            const invalid = Boolean(rate && text && amount === null && !incomplete);
            const error = this.dashboard.el('jewelryWeightError');
            this.weight.setAttribute('aria-invalid', String(invalid));
            if (invalid) this.weight.setAttribute('aria-describedby', 'jewelryWeightError');
            else this.weight.removeAttribute('aria-describedby');
            error.textContent = ambiguous ? weightSeparatorHelp : weightHelp;
            error.hidden = !invalid;
            this.dashboard.el('jewelryEstimate').textContent = amount === null ? '—' : this.format.formatMoney(amount);
            if (rate) {
                const { publishedDate } = this.quote.quote;
                this.dashboard.el('jewelryEstimateRate').textContent =
                    `${rate.karat} · ${this.format.formatMoney(rate.buybackPricePerGram)}/gram · publikasi ${this.format.formatDate(publishedDate)}`;
            }
        }

        /** Dibacakan sekali setelah pengguna berhenti mengetik, bukan pada setiap ketukan. */
        announceEstimate() {
            this.window.clearTimeout(this.estimateTimer);
            this.estimateTimer = this.window.setTimeout(() => {
                const estimate = this.dashboard.el('jewelryEstimate').textContent;
                if (estimate !== '—') this.dashboard.announce(`Estimasi diterima ${estimate}`);
            }, 700);
        }

        markTargetPrice(invalid) {
            this.dashboard.el('jewelryTargetError').hidden = !invalid;
            if (invalid) {
                this.targetPrice.setAttribute('aria-invalid', 'true');
                this.targetPrice.setAttribute('aria-describedby', 'jewelryTargetError');
                this.targetPrice.focus();
            } else {
                this.targetPrice.removeAttribute('aria-invalid');
                this.targetPrice.removeAttribute('aria-describedby');
            }
        }

        renderTargetControls() {
            const available = this.storageReady && this.logic.positiveInteger(this.quote?.snapshotId);
            this.targetKarat.disabled = !available || this.saving;
            this.targetPrice.disabled = !available || this.saving;
            this.saveButton.disabled = !available || this.saving;
            this.saveButton.textContent = this.saving ? 'Menyimpan…' : 'Simpan target';
            if (this.storageReady && this.quote && !available) {
                this.showStatus('Target harga tersedia setelah backend diperbarui.');
            }
        }

        showStatus(message, error = false) {
            const status = this.dashboard.el('jewelryTargetStatus');
            status.textContent = message;
            status.dataset.error = String(error);
            status.hidden = !message;
        }

        loadTargets() {
            try {
                this.targets = this.logic.readTargets(this.window.localStorage.getItem(this.logic.TARGET_STORAGE_KEY));
                this.storageReady = true;
                this.renderTargets();
            } catch (_) {
                this.storageReady = false;
                this.showStatus('Penyimpanan target di browser ini belum dapat dibaca.', true);
            }
        }

        writeTargets(targets) {
            this.window.localStorage.setItem(this.logic.TARGET_STORAGE_KEY, JSON.stringify(targets));
            this.targets = targets;
            this.renderTargets();
        }

        async saveTarget() {
            if (this.saveButton.disabled) return;
            const karat = this.targetKarat.value;
            const price = this.logic.readTargetPrice(this.targetPrice.value);
            this.markTargetPrice(price === null);
            if (price === null) return;

            const focused = this.document.activeElement;
            this.saving = true;
            this.renderTargetControls();
            try {
                const latest = await this.request(latestUrl);
                if (!this.logic.positiveInteger(latest?.snapshotId) || !latest.quote?.prices?.some(rate => rate.karat === karat)) {
                    throw new Error('Kadar yang dipilih belum tersedia untuk dipantau.');
                }
                const previous = this.logic.readTargets(this.window.localStorage.getItem(this.logic.TARGET_STORAGE_KEY));
                this.writeTargets([...previous.filter(target => target.karat !== karat),
                    { karat, price, afterId: latest.snapshotId, reached: null }]);
                this.targetPrice.value = '';
                this.showStatus(`Target ${karat} tersimpan.`);
                this.dashboard.loadJewelry();
            } catch (_) {
                this.showStatus('Target belum tersimpan. Coba lagi saat backend dan penyimpanan browser tersedia.', true);
            } finally {
                this.saving = false;
                this.renderTargetControls();
                // Kolom yang sempat dinonaktifkan kehilangan fokus; kembalikan bila pengguna belum pindah.
                if (this.document.activeElement === this.document.body) focused?.focus();
            }
        }

        removeTarget(karat) {
            try {
                const current = this.logic.readTargets(this.window.localStorage.getItem(this.logic.TARGET_STORAGE_KEY));
                this.writeTargets(current.filter(target => target.karat !== karat));
                this.showStatus(`Target ${karat} dihapus.`);
            } catch (_) {
                this.showStatus('Target belum dapat dihapus. Coba lagi.', true);
            }
        }

        renderTargets() {
            const list = this.dashboard.el('jewelryTargetList');
            const buttons = () => Array.from(list.querySelectorAll('button'));
            const focusedIndex = buttons().indexOf(this.document.activeElement);
            const rows = this.targets.map(target => {
                const row = this.document.createElement('li');
                const detail = this.document.createElement('div');
                const title = this.document.createElement('strong');
                const status = this.document.createElement('p');
                const remove = this.document.createElement('button');
                row.dataset.reached = String(Boolean(target.reached));
                title.textContent = `${target.karat} · ${this.format.formatMoney(target.price)}/gram`;
                status.className = 'jewelry-tool-note';
                status.textContent = target.reached
                    ? `Tercapai · ${this.format.formatMoney(target.reached.price)}/gram pada ${this.format.formatDate(target.reached.publishedDate)}`
                    : 'Menunggu publikasi baru';
                remove.className = 'button secondary-button';
                remove.type = 'button';
                remove.textContent = 'Hapus';
                remove.setAttribute('aria-label', `Hapus target ${target.karat}`);
                remove.addEventListener('click', () => this.removeTarget(target.karat));
                detail.append(title, status);
                row.append(detail, remove);
                return row;
            });
            list.replaceChildren(...rows);
            list.hidden = !rows.length;
            this.renderVisibility();
            if (focusedIndex >= 0) (buttons()[Math.min(focusedIndex, rows.length - 1)] || this.targetPrice).focus();
        }

        request(url) {
            return this.dashboard.requestJson(url, { cache: 'no-store', signal: this.window.AbortSignal?.timeout?.(15_000) });
        }

        async syncTargets() {
            if (this.syncing || !this.storageReady) return;
            let afterId = this.logic.targetCursor(this.targets);
            if (!Number.isFinite(afterId)) {
                // Target terakhir bisa saja tercapai atau dihapus di tab lain setelah pemeriksaan di sini gagal.
                this.clearCheckFailure();
                return;
            }
            this.syncing = true;
            try {
                let hasMore;
                do {
                    const page = this.logic.readPublications(await this.request(`${publicationsUrl}?afterId=${afterId}`), afterId);
                    const current = this.logic.readTargets(this.window.localStorage.getItem(this.logic.TARGET_STORAGE_KEY));
                    const result = this.logic.checkTargets(current, page.items);
                    if (result.targets !== current) this.writeTargets(result.targets);
                    result.reached.forEach(target => this.notify(target));
                    const lastId = page.items[page.items.length - 1]?.id;
                    if (lastId && lastId > this.quote?.snapshotId && !this.document.hidden) this.dashboard.loadJewelry();
                    afterId = this.logic.targetCursor(result.targets);
                    hasMore = page.hasMore && Number.isFinite(afterId);
                } while (hasMore);
                this.clearCheckFailure();
            } catch (_) {
                this.checkFailed = true;
                this.showStatus('Pemeriksaan target tertunda. Dashboard akan mencoba lagi.', true);
            } finally {
                this.syncing = false;
            }
        }

        clearCheckFailure() {
            if (this.checkFailed) this.showStatus('');
            this.checkFailed = false;
        }

        renderPermission() {
            const permission = this.notificationsUnavailable ? 'unsupported' : this.window.Notification?.permission || 'unsupported';
            this.dashboard.el('jewelryNotificationButton').hidden = permission !== 'default';
            this.dashboard.el('jewelryNotificationStatus').textContent = notificationNotes[permission];
        }

        /** Chrome di Android memberi izin tetapi menolak konstruktor ini, jadi keberhasilannya harus dicoba. */
        showSystemNotification(title, options) {
            try {
                return new this.window.Notification(title, options);
            } catch (_) {
                this.notificationsUnavailable = true;
                this.renderPermission();
                return null;
            }
        }

        async requestNotifications() {
            try {
                await this.window.Notification.requestPermission();
            } catch (_) {
                this.notificationsUnavailable = true;
            }
            this.renderPermission();
            if (this.window.Notification?.permission === 'granted') {
                this.showSystemNotification('Notifikasi target aktif', { body: 'Anda akan diberi tahu saat target buyback tercapai.', tag: 'buyback-aktif' });
            }
        }

        notify(target) {
            const title = `Target buyback ${target.karat} tercapai`;
            const price = this.format.formatMoney(target.reached.price);
            const published = `publikasi ${this.format.formatDate(target.reached.publishedDate)}`;
            this.dashboard.showToast(`${title} · ${price}/gram, ${published}`);
            if (this.window.Notification?.permission !== 'granted') return;
            const notification = this.showSystemNotification(title, {
                body: `${price}/gram · Jakarta Signature, ${published}`, tag: `buyback-${target.karat}-${target.afterId}`
            });
            if (!notification) return;
            notification.onclick = () => {
                this.window.focus();
                this.dashboard.el('jewelryTargets').scrollIntoView();
            };
        }
    }

    globalScope.JewelryBuybackTools = JewelryBuybackTools;
})(typeof globalThis !== 'undefined' ? globalThis : this);

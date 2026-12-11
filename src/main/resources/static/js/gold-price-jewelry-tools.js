(function (globalScope) {
    'use strict';

    const latestUrl = '/gold-price/jewelry/buyback/latest';
    const publicationsUrl = '/gold-price/jewelry/buyback/publications';
    const defaultNotificationNote = 'Target tersimpan di browser ini.';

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

            this.calculatorKarat.addEventListener('change', () => this.renderEstimate());
            this.weight.addEventListener('input', () => this.renderEstimate());
            this.targetPrice.addEventListener('input', () => {
                if (!this.targetPrice.hasAttribute('aria-invalid')) return;
                this.targetPrice.removeAttribute('aria-invalid');
                this.showStatus('');
            });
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
            dashboard.el('jewelryTools').hidden = false;
            this.syncTargets();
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
            this.renderEstimate();
            this.renderTargetControls();
            if (changed) this.syncTargets();
        }

        renderEstimate() {
            const rate = this.quote?.quote.prices.find(price => price.karat === this.calculatorKarat.value);
            const amount = rate ? this.logic.estimateBuyback(rate.buybackPricePerGram, this.weight.value) : null;
            const invalid = Boolean(this.weight.value.trim() && amount === null);
            this.weight.setAttribute('aria-invalid', String(invalid));
            if (invalid) this.weight.setAttribute('aria-describedby', 'jewelryWeightError');
            else this.weight.removeAttribute('aria-describedby');
            this.dashboard.el('jewelryWeightError').hidden = !invalid;
            this.dashboard.el('jewelryEstimate').textContent = amount === null ? '—' : this.format.formatMoney(amount);
            if (rate) {
                const { publishedDate } = this.quote.quote;
                this.dashboard.el('jewelryEstimateRate').textContent =
                    `${rate.karat} · ${this.format.formatMoney(rate.buybackPricePerGram)}/gram · ${this.format.formatDate(publishedDate)}`;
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
            if (price === null) {
                this.targetPrice.setAttribute('aria-invalid', 'true');
                this.showStatus('Masukkan target dalam rupiah, misalnya 2.000.000.', true);
                this.targetPrice.focus();
                return;
            }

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
        }

        request(url) {
            return this.dashboard.requestJson(url, { cache: 'no-store', signal: this.window.AbortSignal?.timeout?.(15_000) });
        }

        async syncTargets() {
            if (this.syncing || !this.storageReady || this.document.hidden) return;
            let afterId = this.logic.targetCursor(this.targets);
            if (!Number.isFinite(afterId)) return;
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
                    if (lastId && lastId > this.quote?.snapshotId) this.dashboard.loadJewelry();
                    afterId = this.logic.targetCursor(result.targets);
                    hasMore = page.hasMore && Number.isFinite(afterId) && !this.document.hidden;
                } while (hasMore);
                if (this.checkFailed) this.showStatus('');
                this.checkFailed = false;
            } catch (_) {
                this.checkFailed = true;
                this.showStatus('Pemeriksaan target tertunda. Dashboard akan mencoba lagi.', true);
            } finally {
                this.syncing = false;
            }
        }

        renderPermission() {
            const permission = this.window.Notification?.permission;
            const button = this.dashboard.el('jewelryNotificationButton');
            const status = this.dashboard.el('jewelryNotificationStatus');
            button.hidden = permission !== 'default';
            status.textContent = permission === 'granted'
                ? 'Notifikasi browser aktif selama dashboard terbuka.'
                : defaultNotificationNote;
        }

        async requestNotifications() {
            try {
                await this.window.Notification.requestPermission();
            } catch (_) {
                this.showStatus('Status target tetap dapat dilihat di halaman ini.');
            }
            this.renderPermission();
        }

        notify(target) {
            const title = `Target buyback ${target.karat} tercapai`;
            const price = this.format.formatMoney(target.reached.price);
            this.dashboard.showToast(`${title} · ${price}/gram`);
            if (this.window.Notification?.permission !== 'granted') return;
            try {
                const notification = new this.window.Notification(title, {
                    body: `${price}/gram · Jakarta Signature`, tag: `buyback-${target.karat}-${target.afterId}`
                });
                notification.onclick = () => {
                    this.window.focus();
                    this.dashboard.el('jewelryTargets').scrollIntoView();
                };
            } catch (_) {
                // Some mobile browsers require a service worker. The dashboard already shows the result.
            }
        }
    }

    globalScope.JewelryBuybackTools = JewelryBuybackTools;
})(typeof globalThis !== 'undefined' ? globalThis : this);

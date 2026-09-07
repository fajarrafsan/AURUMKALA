package id.aurumkala.scheduler;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.service.goldprice.OfficialGoldPriceService;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Component
@ConditionalOnProperty(
        name = "gold.price.official.scheduler-enabled",
        havingValue = "true",
        matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class OfficialGoldPriceScheduler {
    private final OfficialGoldPriceService service;

    @Scheduled(
            cron = "${gold.price.official.schedule:0 45 8,12,16 * * MON-SAT}",
            zone = "${gold.price.official.zone:Asia/Jakarta}")
    public void refreshOfficialPrices() {
        refresh(OfficialGoldBrand.ANTAM);
        refresh(OfficialGoldBrand.UBS);
    }

    private void refresh(OfficialGoldBrand brand) {
        try {
            var result = service.refresh(brand);
            if (result.fallback()) {
                log.warn("Sinkronisasi harga resmi {} memakai data terakhir karena sumber tidak tersedia", brand);
            } else {
                log.info("Harga resmi {} berhasil disinkronkan pada {}", brand, result.fetchedAt());
            }
        } catch (RuntimeException ex) {
            // Kegagalan satu penerbit tidak boleh mencegah penerbit lain disinkronkan.
            log.warn("Sinkronisasi harga resmi {} gagal: {}", brand, ex.getMessage());
        }
    }
}

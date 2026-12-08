package id.aurumkala.scheduler;

import java.util.List;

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
    /** Sumber yang tampil di dashboard. ANTAM hanya dibaca saat diminta lewat API karena situsnya menolak aplikasi. */
    private static final List<OfficialGoldBrand> SCHEDULED =
            List.of(OfficialGoldBrand.ANTAM_GALERI24, OfficialGoldBrand.UBS);

    private final OfficialGoldPriceService service;

    @Scheduled(
            cron = "${gold.price.official.schedule:0 45 8,12,16 * * MON-SAT}",
            zone = "${gold.price.official.zone:Asia/Jakarta}")
    public void refreshOfficialPrices() {
        SCHEDULED.forEach(this::refresh);
    }

    private void refresh(OfficialGoldBrand brand) {
        try {
            var result = service.refresh(brand);
            if (result.fallback()) {
                log.warn("{} memakai data terakhir karena sumber tidak tersedia", brand.title());
            } else {
                log.info("{} berhasil disinkronkan pada {}", brand.title(), result.fetchedAt());
            }
        } catch (RuntimeException ex) {
            // Kegagalan satu penerbit tidak boleh mencegah penerbit lain disinkronkan.
            log.warn("{} gagal disinkronkan: {}", brand.title(), ex.getMessage());
        }
    }
}

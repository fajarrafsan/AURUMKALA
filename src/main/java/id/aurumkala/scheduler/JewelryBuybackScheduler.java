package id.aurumkala.scheduler;

import java.util.concurrent.TimeUnit;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import id.aurumkala.service.goldprice.GoldPriceUnavailableException;
import id.aurumkala.service.goldprice.JewelryBuybackService;
import lombok.RequiredArgsConstructor;

@Component
@ConditionalOnProperty(name = "gold.price.official.scheduler-enabled", havingValue = "true", matchIfMissing = true)
@RequiredArgsConstructor
public class JewelryBuybackScheduler {
    private final JewelryBuybackService service;

    @Scheduled(initialDelay = 5, fixedDelay = 60, timeUnit = TimeUnit.SECONDS)
    public void refreshJewelryPrices() {
        try {
            service.latest();
        } catch (GoldPriceUnavailableException ignored) {
            // Service sudah mencatat kegagalan sumber dan mengatur jeda percobaan berikutnya.
        }
    }
}

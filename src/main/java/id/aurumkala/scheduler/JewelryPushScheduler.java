package id.aurumkala.scheduler;

import java.util.concurrent.TimeUnit;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import id.aurumkala.service.goldprice.JewelryPushService;
import lombok.RequiredArgsConstructor;

@Component
@ConditionalOnProperty(name = "gold.price.jewelry.push.enabled", havingValue = "true")
@RequiredArgsConstructor
public class JewelryPushScheduler {
    private final JewelryPushService service;

    @Scheduled(initialDelay = 5, fixedDelay = 20, timeUnit = TimeUnit.SECONDS)
    public void sendPriceNotifications() {
        service.checkRegisteredDevices();
    }
}

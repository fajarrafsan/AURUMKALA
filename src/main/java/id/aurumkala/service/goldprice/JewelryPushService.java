package id.aurumkala.service.goldprice;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import id.aurumkala.dto.goldprice.JewelryBuybackPublications.Publication;
import id.aurumkala.dto.goldprice.JewelryPushSubscription;
import id.aurumkala.model.goldprice.JewelryPushDevice;
import id.aurumkala.repository.goldprice.JewelryPushDeviceRepository;
import lombok.extern.slf4j.Slf4j;

@Service
@Slf4j
public class JewelryPushService {
    private static final Duration PUBLICATION_CHECK_INTERVAL = Duration.ofSeconds(20);
    private static final Duration FIRST_RECEIPT_DELAY = Duration.ofMinutes(15);
    private static final Duration RECEIPT_RETRY_DELAY = Duration.ofMinutes(5);
    private static final int MAX_ATTEMPTS = 8;
    private static final int DEVICE_BATCH_SIZE = 20;
    private static final Duration RUN_BUDGET = Duration.ofSeconds(15);
    private static final Locale INDONESIAN = Locale.forLanguageTag("id-ID");
    private static final DateTimeFormatter MESSAGE_DATE = DateTimeFormatter.ofPattern("d MMM uuuu", INDONESIAN);

    private final JewelryPushDeviceRepository devices;
    private final JewelryBuybackService buyback;
    private final ExpoPushClient expo;
    private final ObjectMapper mapper;
    private final TransactionTemplate transactions;
    private final boolean enabled;
    private final Clock clock;

    @Autowired
    JewelryPushService(JewelryPushDeviceRepository devices, JewelryBuybackService buyback,
            ExpoPushClient expo, ObjectMapper mapper, PlatformTransactionManager transactionManager,
            @Value("${gold.price.jewelry.push.enabled:false}") boolean enabled) {
        this(devices, buyback, expo, mapper, transactionManager, enabled, Clock.systemUTC());
    }

    JewelryPushService(JewelryPushDeviceRepository devices, JewelryBuybackService buyback,
            ExpoPushClient expo, ObjectMapper mapper, PlatformTransactionManager transactionManager,
            boolean enabled, Clock clock) {
        this.devices = devices;
        this.buyback = buyback;
        this.expo = expo;
        this.mapper = mapper;
        this.transactions = new TransactionTemplate(transactionManager);
        this.enabled = enabled;
        this.clock = clock;
    }

    @Transactional
    public boolean register(String deviceId, JewelryPushSubscription subscription) {
        if (!enabled) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Layanan push belum aktif di backend.");
        }

        String token = subscription.expoPushToken();
        var device = devices.lockById(deviceId).orElseGet(() -> new JewelryPushDevice(deviceId, token));
        devices.deleteOtherRegistrations(token, deviceId);
        boolean tokenChanged = !device.getExpoToken().equals(token);
        var previous = readTargets(device).stream().collect(Collectors.toMap(Watch::karat, watch -> watch));
        var targets = new ArrayList<Watch>();
        for (var target : subscription.targets()) {
            Watch stored = previous.get(target.karat());
            if (stored != null && stored.armId().equals(target.armId())) {
                if (stored.pricePerGram() != target.pricePerGram()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Gunakan ID baru untuk perubahan target.");
                }
                // Receipt milik token lama tidak menentukan status token pengganti.
                if (tokenChanged && stored.delivery() != null && stored.delivery().ticket() != null) {
                    stored = stored.withDelivery(stored.delivery().finish());
                }
                targets.add(stored);
            } else if (!target.completed()) {
                targets.add(new Watch(target.armId(), target.karat(), target.pricePerGram(), target.afterId(), null));
            }
        }
        device.update(token, encodeTargets(targets), targets.isEmpty() ? null : clock.instant());
        devices.saveAndFlush(device);
        return device.isActive();
    }

    @Transactional
    public void unregister(String deviceId) {
        devices.lockById(deviceId).ifPresent(devices::delete);
    }

    public void checkRegisteredDevices() {
        Instant now = clock.instant();
        long deadline = System.nanoTime() + RUN_BUDGET.toNanos();
        var failed = new HashSet<String>();
        while (true) {
            // Perangkat yang gagal tetap jatuh tempo; halamannya diperlebar agar tidak menutup antrean.
            var due = devices.findDueIds(now, PageRequest.of(0, DEVICE_BATCH_SIZE + failed.size())).stream()
                    .filter(id -> !failed.contains(id)).toList();
            if (due.isEmpty()) return;
            for (String id : due) {
                if (Thread.currentThread().isInterrupted() || System.nanoTime() >= deadline) return;
                try {
                    // Target dan receipt diperbarui bersama. Kunci hanya mencakup satu instalasi.
                    transactions.executeWithoutResult(status -> devices.lockById(id).ifPresent(this::checkDevice));
                } catch (RuntimeException ex) {
                    failed.add(id);
                    log.warn("Pemeriksaan push buyback tertunda ({})", ex.getClass().getSimpleName());
                }
            }
        }
    }

    private void checkDevice(JewelryPushDevice device) {
        Instant now = clock.instant();
        if (!device.isActive() || device.getNextCheckAt() == null || device.getNextCheckAt().isAfter(now)) return;

        var targets = new ArrayList<>(readTargets(device));
        long oldestCursor = targets.stream().filter(watch -> watch.delivery() == null)
                .mapToLong(Watch::afterId).min().orElse(-1);
        if (oldestCursor >= 0) {
            var items = buyback.publications(oldestCursor).items();
            targets.replaceAll(watch -> match(watch, items, now));
        }

        handleReceipts(device, targets, now);
        if (device.isActive()) sendPending(device, targets, now);

        Instant nextCheck = targets.stream().filter(watch -> watch.delivery() == null || !watch.delivery().finished())
                .map(watch -> watch.delivery() == null ? now.plus(PUBLICATION_CHECK_INTERVAL) : watch.delivery().checkAt())
                .min(Instant::compareTo).orElse(null);
        device.update(device.getExpoToken(), encodeTargets(targets), nextCheck);
    }

    private static Watch match(Watch watch, List<Publication> publications, Instant now) {
        if (watch.delivery() != null) return watch;
        Watch checked = watch;
        for (Publication item : publications) {
            if (item.id() <= watch.afterId()) continue;
            var hit = item.prices().stream().filter(rate -> rate.karat().equals(watch.karat())
                    && rate.buybackPricePerGram().compareTo(BigDecimal.valueOf(watch.pricePerGram())) >= 0).findFirst();
            checked = new Watch(watch.armId(), watch.karat(), watch.pricePerGram(), item.id(), null);
            if (hit.isPresent()) {
                return checked.withDelivery(new Delivery(item.publishedDate(), hit.get().buybackPricePerGram(),
                        null, now, 0, false));
            }
        }
        return checked;
    }

    private void sendPending(JewelryPushDevice device, List<Watch> targets, Instant now) {
        var pending = dueTargets(targets, now, false);
        if (pending.isEmpty()) return;

        var messages = pending.stream().map(index -> message(device.getExpoToken(), targets.get(index))).toList();
        try {
            var sent = expo.send(messages);
            for (int i = 0; i < pending.size(); i++) {
                int index = pending.get(i);
                Watch watch = targets.get(index);
                var ticket = sent.get(i);
                Delivery outcome = ticket.ok()
                        ? watch.delivery().accepted(ticket.ticketId(), now)
                        : handleProviderError(device, watch.delivery(), ticket.error(), now);
                targets.set(index, watch.withDelivery(outcome));
            }
        } catch (ExpoPushClient.PushException ex) {
            retryBatch(targets, pending, now, ex.retryable());
            log.warn("Expo belum dapat menerima pengiriman push buyback.");
        }
    }

    private void handleReceipts(JewelryPushDevice device, List<Watch> targets, Instant now) {
        var waiting = dueTargets(targets, now, true);
        if (waiting.isEmpty()) return;
        try {
            var receipts = expo.receipts(waiting.stream().map(index -> targets.get(index).delivery().ticket()).toList());
            for (int index : waiting) {
                Watch watch = targets.get(index);
                Delivery delivery = watch.delivery();
                var receipt = receipts.get(delivery.ticket());
                if (receipt == null) {
                    delivery = delivery.retry(now, false);
                } else if (receipt.ok()) {
                    delivery = delivery.finish();
                } else {
                    delivery = handleProviderError(device, delivery, receipt.error(), now);
                }
                targets.set(index, watch.withDelivery(delivery));
            }
        } catch (ExpoPushClient.PushException ex) {
            retryBatch(targets, waiting, now, ex.retryable());
            log.warn("Receipt push buyback dari Expo belum dapat diperiksa.");
        }
    }

    private static Delivery handleProviderError(JewelryPushDevice device, Delivery delivery, String error, Instant now) {
        if ("DeviceNotRegistered".equals(error)) {
            device.deactivate();
            return delivery.finish();
        }
        if ("MessageRateExceeded".equals(error) || "InvalidCredentials".equals(error) || "MismatchSenderId".equals(error)) {
            return delivery.retry(now, true);
        }
        log.warn("Expo menolak satu pemberitahuan buyback.");
        return delivery.finish();
    }

    private static List<Integer> dueTargets(List<Watch> targets, Instant now, boolean receipt) {
        var due = new ArrayList<Integer>();
        for (int index = 0; index < targets.size(); index++) {
            Delivery item = targets.get(index).delivery();
            if (item != null && !item.finished() && !item.checkAt().isAfter(now) && (item.ticket() != null) == receipt) {
                due.add(index);
            }
        }
        return due;
    }

    private static void retryBatch(List<Watch> targets, List<Integer> indexes, Instant now, boolean retryable) {
        for (int index : indexes) {
            Watch watch = targets.get(index);
            var delivery = retryable ? watch.delivery().retry(now, false) : watch.delivery().finish();
            targets.set(index, watch.withDelivery(delivery));
        }
    }

    private static ExpoPushClient.Message message(String token, Watch watch) {
        String amount = NumberFormat.getIntegerInstance(INDONESIAN).format(watch.delivery().price());
        String tag = "buyback-" + watch.armId();
        return new ExpoPushClient.Message(token, "Target buyback " + watch.karat() + " tercapai",
                "Rp" + amount + " per gram di Jakarta Signature, publikasi "
                        + watch.delivery().publishedDate().format(MESSAGE_DATE),
                ExpoPushClient.CHANNEL_ID, "high", "default", 86_400,
                tag, tag, Map.of("type", "jewelry-buyback-target", "karat", watch.karat(),
                        "publicationId", Long.toString(watch.afterId()), "publishedDate", watch.delivery().publishedDate().toString()));
    }

    private List<Watch> readTargets(JewelryPushDevice device) {
        try {
            return mapper.readValue(device.getTargetsJson(), new TypeReference<>() { });
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Gagal membaca target push buyback.", ex);
        }
    }

    private String encodeTargets(List<Watch> targets) {
        try {
            return mapper.writeValueAsString(targets);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Gagal menyimpan target push buyback.", ex);
        }
    }

    private record Watch(String armId, String karat, long pricePerGram, long afterId, Delivery delivery) {
        Watch withDelivery(Delivery next) {
            return new Watch(armId, karat, pricePerGram, afterId, next);
        }
    }

    private record Delivery(LocalDate publishedDate, BigDecimal price, String ticket, Instant checkAt,
            int attempts, boolean finished) {
        Delivery accepted(String id, Instant now) {
            return new Delivery(publishedDate, price, id, now.plus(FIRST_RECEIPT_DELAY), attempts, false);
        }

        Delivery finish() {
            return new Delivery(publishedDate, price, ticket, checkAt, attempts, true);
        }

        Delivery retry(Instant now, boolean resend) {
            if (attempts + 1 >= MAX_ATTEMPTS) return finish();
            String retryTicket = resend ? null : ticket;
            Duration delay = retryTicket == null ? Duration.ofSeconds(30L << Math.min(attempts, 6)) : RECEIPT_RETRY_DELAY;
            return new Delivery(publishedDate, price, retryTicket, now.plus(delay), attempts + 1, false);
        }
    }
}

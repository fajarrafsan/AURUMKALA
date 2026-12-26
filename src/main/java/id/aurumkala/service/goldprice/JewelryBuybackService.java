package id.aurumkala.service.goldprice;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Set;
import java.util.concurrent.locks.ReentrantLock;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

import id.aurumkala.dto.goldprice.JewelryBuybackPublications;
import id.aurumkala.dto.goldprice.JewelryBuybackPublications.Publication;
import id.aurumkala.dto.goldprice.JewelryBuybackQuote;
import id.aurumkala.dto.goldprice.JewelryBuybackResponse;
import id.aurumkala.model.goldprice.JewelryBuybackSnapshot;
import id.aurumkala.repository.goldprice.JewelryBuybackSnapshotRepository;
import lombok.extern.slf4j.Slf4j;

@Service
@Slf4j
public class JewelryBuybackService {
    private static final int PUBLICATION_PAGE_SIZE = 100;
    private static final ZoneId PUBLISHER_ZONE = ZoneId.of("Asia/Jakarta");
    private final OfficialGoldPageClient pages;
    private final OfficialGoldParser parser;
    private final JewelryBuybackSnapshotRepository repository;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final Duration cacheTtl;
    private final Duration failureCooldown;
    private final ReentrantLock refreshLock = new ReentrantLock();
    private volatile State state = new State(null, Instant.MIN, Instant.MIN);

    @Autowired
    public JewelryBuybackService(OfficialGoldPageClient pages, OfficialGoldParser parser,
            JewelryBuybackSnapshotRepository repository, ObjectMapper mapper,
            @Value("${gold.price.official.cache-seconds:900}") long cacheSeconds,
            @Value("${gold.price.official.failure-retry-seconds:120}") long failureRetrySeconds) {
        this(pages, parser, repository, mapper, Clock.systemUTC(),
                Duration.ofSeconds(cacheSeconds), Duration.ofSeconds(failureRetrySeconds));
    }

    JewelryBuybackService(OfficialGoldPageClient pages, OfficialGoldParser parser,
            JewelryBuybackSnapshotRepository repository, ObjectMapper mapper,
            Clock clock, Duration cacheTtl, Duration failureCooldown) {
        this.pages = pages;
        this.parser = parser;
        this.repository = repository;
        this.mapper = mapper;
        this.clock = clock;
        this.cacheTtl = cacheTtl;
        this.failureCooldown = failureCooldown;
    }

    public JewelryBuybackResponse latest() {
        State current = state;
        if (current.isSettled(clock.instant())) return stored(current);
        // Selama satu permintaan membaca sumber, permintaan lain memakai harga yang sudah ada.
        if (current.snapshot() == null) {
            refreshLock.lock();
        } else if (!refreshLock.tryLock()) {
            return stored(current);
        }
        try {
            current = state;
            return current.isSettled(clock.instant()) ? stored(current) : refresh(current.snapshot());
        } finally {
            refreshLock.unlock();
        }
    }

    private JewelryBuybackResponse refresh(Snapshot known) {
        Snapshot previous = known != null ? known
                : repository.findFirstByOrderByIdDesc().map(this::read).orElse(null);
        try {
            var quote = parser.jakartaSignature(pages.get(OfficialGoldPageClient.JAKARTA_SIGNATURE));
            var fetchedAt = clock.instant();
            // Selisih satu hari ditoleransi; tanggal yang lebih jauh berarti sumber salah tulis.
            var latestPlausibleDate = LocalDate.ofInstant(fetchedAt, PUBLISHER_ZONE).plusDays(1);
            if (quote.publishedDate().isAfter(latestPlausibleDate)) {
                throw new GoldPriceUnavailableException("Tanggal publikasi berada di masa depan.");
            }
            if (previous != null && quote.publishedDate().isBefore(previous.quote().publishedDate())
                    && !previous.quote().publishedDate().isAfter(latestPlausibleDate)) {
                throw new GoldPriceUnavailableException("Tanggal publikasi lebih lama dari harga yang tersimpan.");
            }
            long id = previous != null && samePublication(quote, previous.quote())
                    ? previous.id()
                    : store(quote, fetchedAt);
            var fresh = new Snapshot(id, quote, fetchedAt);
            state = new State(fresh, fetchedAt.plus(cacheTtl), Instant.MIN);
            return response(fresh, false, false, null);
        } catch (GoldPriceUnavailableException ex) {
            log.warn("Harga buyback perhiasan Jakarta Signature gagal diambil: {}", ex.getMessage());
            state = new State(previous, Instant.MIN, clock.instant().plus(failureCooldown));
            return stored(state);
        }
    }

    public JewelryBuybackPublications publications(long afterId) {
        if (afterId < 0) throw new IllegalArgumentException("afterId harus berupa bilangan bulat nonnegatif.");
        var snapshots = repository.findByIdGreaterThanOrderByIdAsc(afterId,
                PageRequest.of(0, PUBLICATION_PAGE_SIZE + 1));
        var items = snapshots.stream().limit(PUBLICATION_PAGE_SIZE).map(this::read)
                .map(snapshot -> new Publication(snapshot.id(), snapshot.quote().publishedDate(), snapshot.quote().prices()))
                .toList();
        return new JewelryBuybackPublications(items, snapshots.size() > PUBLICATION_PAGE_SIZE);
    }

    private static boolean samePublication(JewelryBuybackQuote first, JewelryBuybackQuote second) {
        return first.publishedDate().equals(second.publishedDate())
                && Set.copyOf(first.prices()).equals(Set.copyOf(second.prices()));
    }

    private long store(JewelryBuybackQuote quote, Instant fetchedAt) {
        try {
            return repository.save(JewelryBuybackSnapshot.builder().fetchedAt(fetchedAt)
                    .quoteJson(mapper.writeValueAsString(quote)).build()).getId();
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Gagal menyiapkan harga buyback perhiasan untuk disimpan.", ex);
        }
    }

    private Snapshot read(JewelryBuybackSnapshot entity) {
        try {
            return new Snapshot(entity.getId(), mapper.readValue(entity.getQuoteJson(), JewelryBuybackQuote.class),
                    entity.getFetchedAt());
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Gagal membaca harga buyback perhiasan yang tersimpan.", ex);
        }
    }

    /** Harga yang sudah ada; ditandai fallback selama percobaan terakhir ke sumber gagal. */
    private static JewelryBuybackResponse stored(State state) {
        if (state.snapshot() == null) {
            throw new GoldPriceUnavailableException("Harga buyback perhiasan Jakarta Signature belum tersedia.");
        }
        return state.lastAttemptFailed()
                ? response(state.snapshot(), true, true,
                        "Jakarta Signature belum dapat diperbarui. Harga berasal dari pengambilan terakhir.")
                : response(state.snapshot(), true, false, null);
    }

    private static JewelryBuybackResponse response(Snapshot snapshot, boolean cached, boolean fallback, String warning) {
        return new JewelryBuybackResponse(snapshot.quote(), snapshot.id(), snapshot.fetchedAt(),
                cached, fallback, warning);
    }

    private record Snapshot(long id, JewelryBuybackQuote quote, Instant fetchedAt) { }

    private record State(Snapshot snapshot, Instant refreshAt, Instant retryAt) {
        boolean isSettled(Instant now) {
            return now.isBefore(refreshAt) || now.isBefore(retryAt);
        }

        boolean lastAttemptFailed() {
            return retryAt.isAfter(Instant.MIN);
        }
    }
}

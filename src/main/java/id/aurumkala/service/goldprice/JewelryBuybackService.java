package id.aurumkala.service.goldprice;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Set;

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
    private final OfficialGoldPageClient pages;
    private final OfficialGoldParser parser;
    private final JewelryBuybackSnapshotRepository repository;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final Duration cacheTtl;
    private final Duration failureCooldown;
    private Snapshot lastSnapshot;
    private Instant refreshAt = Instant.MIN;
    private Instant retryAt = Instant.MIN;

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

    public synchronized JewelryBuybackResponse latest() {
        Instant now = clock.instant();
        if (now.isBefore(refreshAt)) {
            return response(true, false, null);
        }
        if (now.isBefore(retryAt)) return fallback();

        if (lastSnapshot == null) {
            lastSnapshot = repository.findFirstByOrderByIdDesc().map(this::read).orElse(null);
        }
        try {
            var quote = parser.jakartaSignature(pages.get(OfficialGoldPageClient.JAKARTA_SIGNATURE));
            var fetchedAt = clock.instant();
            if (lastSnapshot != null && quote.publishedDate().isBefore(lastSnapshot.quote().publishedDate())) {
                throw new GoldPriceUnavailableException("Tanggal publikasi lebih lama dari harga yang tersimpan.");
            }
            long id = lastSnapshot != null && samePublication(quote, lastSnapshot.quote())
                    ? lastSnapshot.id()
                    : store(quote, fetchedAt);
            lastSnapshot = new Snapshot(id, quote, fetchedAt);
            refreshAt = fetchedAt.plus(cacheTtl);
            retryAt = Instant.MIN;
            return response(false, false, null);
        } catch (GoldPriceUnavailableException ex) {
            log.warn("Harga buyback perhiasan Jakarta Signature gagal diambil: {}", ex.getMessage());
            retryAt = clock.instant().plus(failureCooldown);
            return fallback();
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

    private JewelryBuybackResponse fallback() {
        if (lastSnapshot == null) {
            throw new GoldPriceUnavailableException("Harga buyback perhiasan Jakarta Signature belum tersedia.");
        }
        return response(true, true,
                "Jakarta Signature belum dapat diperbarui. Harga berasal dari pengambilan terakhir.");
    }

    private JewelryBuybackResponse response(boolean cached, boolean fallback, String warning) {
        return new JewelryBuybackResponse(lastSnapshot.quote(), lastSnapshot.id(), lastSnapshot.fetchedAt(),
                cached, fallback, warning);
    }

    private record Snapshot(long id, JewelryBuybackQuote quote, Instant fetchedAt) { }
}

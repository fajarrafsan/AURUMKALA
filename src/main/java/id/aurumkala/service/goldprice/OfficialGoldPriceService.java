package id.aurumkala.service.goldprice;

import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import id.aurumkala.dto.goldprice.OfficialGoldQuote;
import id.aurumkala.dto.goldprice.OfficialGoldResponse;
import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.model.goldprice.OfficialGoldSnapshot;
import id.aurumkala.repository.goldprice.OfficialGoldSnapshotRepository;
import lombok.extern.slf4j.Slf4j;

@Service
@Slf4j
public class OfficialGoldPriceService {
    private final OfficialGoldPageClient pages;
    private final OfficialGoldParser parser;
    private final OfficialGoldSnapshotRepository repository;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final Duration cacheTtl;
    private final Duration failedRefreshCooldown;
    private final Map<OfficialGoldBrand, java.time.Instant> retryAfterFailure = new ConcurrentHashMap<>();
    private final Map<OfficialGoldBrand, Object> locks = Arrays.stream(OfficialGoldBrand.values())
            .collect(Collectors.toUnmodifiableMap(brand -> brand, brand -> new Object()));

    @Autowired
    public OfficialGoldPriceService(OfficialGoldPageClient pages, OfficialGoldParser parser,
            OfficialGoldSnapshotRepository repository, ObjectMapper mapper,
            @Value("${gold.price.official.cache-seconds:900}") long cacheSeconds,
            @Value("${gold.price.official.failure-retry-seconds:120}") long failureRetrySeconds) {
        this(pages, parser, repository, mapper, Clock.systemUTC(), Duration.ofSeconds(cacheSeconds),
                Duration.ofSeconds(failureRetrySeconds));
    }

    OfficialGoldPriceService(OfficialGoldPageClient pages, OfficialGoldParser parser,
            OfficialGoldSnapshotRepository repository, ObjectMapper mapper, Clock clock, Duration cacheTtl) {
        this(pages, parser, repository, mapper, clock, cacheTtl, Duration.ofMinutes(2));
    }

    OfficialGoldPriceService(OfficialGoldPageClient pages, OfficialGoldParser parser,
            OfficialGoldSnapshotRepository repository, ObjectMapper mapper, Clock clock, Duration cacheTtl,
            Duration failedRefreshCooldown) {
        if (cacheTtl.isNegative() || cacheTtl.isZero()) throw new IllegalArgumentException("Cache TTL must be positive");
        if (failedRefreshCooldown.isNegative() || failedRefreshCooldown.isZero()) {
            throw new IllegalArgumentException("Failure retry cooldown must be positive");
        }
        this.pages = pages;
        this.parser = parser;
        this.repository = repository;
        this.mapper = mapper;
        this.clock = clock;
        this.cacheTtl = cacheTtl;
        this.failedRefreshCooldown = failedRefreshCooldown;
    }

    public OfficialGoldResponse latest(OfficialGoldBrand brand) {
        return load(brand, false);
    }

    /**
     * Mengambil ulang publikasi resmi tanpa menggunakan snapshot yang masih berada
     * dalam masa cache. Jika sumber sedang tidak tersedia, snapshot terakhir tetap
     * dikembalikan sebagai fallback oleh alur yang sama dengan {@link #latest}.
     */
    public OfficialGoldResponse refresh(OfficialGoldBrand brand) {
        return load(brand, true);
    }

    private OfficialGoldResponse load(OfficialGoldBrand brand, boolean forceRefresh) {
        Objects.requireNonNull(brand, "brand wajib diisi");
        synchronized (locks.get(brand)) {
            var previous = repository.findFirstByBrandOrderByFetchedAtDescIdDesc(brand).orElse(null);
            var now = clock.instant();
            if (!forceRefresh) {
                if (previous != null) {
                    Duration age = Duration.between(previous.getFetchedAt(), now);
                    if (!age.isNegative() && age.compareTo(cacheTtl) < 0) {
                        return response(previous, brand, true, false);
                    }
                }
                var retryAt = retryAfterFailure.get(brand);
                if (retryAt != null && now.isBefore(retryAt)) {
                    if (previous != null) return response(previous, brand, true, true);
                    throw unavailable(brand);
                }
            }
            OfficialGoldQuote quote;
            try {
                quote = switch (brand) {
                    case ANTAM -> parser.antam(pages.get(OfficialGoldPageClient.ANTAM_SELL),
                            pages.get(OfficialGoldPageClient.ANTAM_BUYBACK));
                    case ANTAM_GALERI24 -> parser.galeri24Antam(pages.get(OfficialGoldPageClient.GALERI24));
                    case UBS -> parser.ubs(pages.get(OfficialGoldPageClient.UBS));
                };
            } catch (GoldPriceUnavailableException ex) {
                log.warn("{} gagal diambil: {} Penyebab: {}", brand.title(), ex.getMessage(),
                        ex.getCause() == null ? "tidak diketahui" : ex.getCause().toString());
                retryAfterFailure.put(brand, now.plus(failedRefreshCooldown));
                if (previous != null) return response(previous, brand, true, true);
                throw unavailable(brand);
            }
            try {
                var saved = repository.save(OfficialGoldSnapshot.builder().brand(brand)
                        .fetchedAt(now.truncatedTo(java.time.temporal.ChronoUnit.MILLIS))
                        .quoteJson(mapper.writeValueAsString(quote)).build());
                retryAfterFailure.remove(brand);
                return response(saved, brand, false, false);
            } catch (JsonProcessingException ex) {
                throw new GoldPriceUnavailableException("Gagal menyimpan harga resmi.");
            }
        }
    }

    public Page<OfficialGoldResponse> history(OfficialGoldBrand brand, int page, int size) {
        if (page < 0 || size < 1 || size > 100) {
            throw new IllegalArgumentException("page minimal 0; size harus antara 1 dan 100.");
        }
        if ((long) page * size > Integer.MAX_VALUE) {
            throw new IllegalArgumentException("page terlalu besar.");
        }
        return repository.findByBrandOrderByFetchedAtDescIdDesc(brand, PageRequest.of(page, size))
                .map(snapshot -> response(snapshot, brand, true, false));
    }

    private OfficialGoldResponse response(OfficialGoldSnapshot snapshot, OfficialGoldBrand brand,
            boolean cached, boolean fallback) {
        try {
            OfficialGoldQuote quote = mapper.readValue(snapshot.getQuoteJson(), OfficialGoldQuote.class);
            if (quote.brand() != brand || !brand.priceType().equals(quote.priceType())) {
                throw new GoldPriceUnavailableException("Data tersimpan tidak cocok dengan sumber resmi yang diminta.");
            }
            return new OfficialGoldResponse(quote, snapshot.getFetchedAt(), cached, fallback,
                    fallback ? warning(brand) : null);
        } catch (JsonProcessingException ex) {
            throw new GoldPriceUnavailableException("Data harga resmi tersimpan tidak dapat dibaca.");
        }
    }

    private static String warning(OfficialGoldBrand brand) {
        return (brand == OfficialGoldBrand.ANTAM_GALERI24 ? "Galeri 24 tidak dapat diakses" : "Sumber resmi tidak tersedia")
                + "; ini salinan terakhir, bukan pembaruan harga.";
    }

    private GoldPriceUnavailableException unavailable(OfficialGoldBrand brand) {
        return new GoldPriceUnavailableException(brand.title()
                + " belum tersedia. Sumber gagal diakses atau formatnya tidak dapat diverifikasi.");
    }
}

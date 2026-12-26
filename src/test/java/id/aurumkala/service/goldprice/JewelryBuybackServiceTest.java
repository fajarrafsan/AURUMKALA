package id.aurumkala.service.goldprice;

import static id.aurumkala.service.goldprice.OfficialGoldPageClient.JAKARTA_SIGNATURE;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.test.context.ContextConfiguration;

import id.aurumkala.repository.goldprice.JewelryBuybackSnapshotRepository;

@DataJpaTest(properties = "spring.jpa.hibernate.ddl-auto=create-drop")
@ContextConfiguration(classes = OfficialGoldRepositoryTest.DatabaseConfig.class)
class JewelryBuybackServiceTest {
    @Autowired
    private JewelryBuybackSnapshotRepository repository;

    @Test
    void cachesThePublishedQuoteAndLabelsTheLastSnapshotAfterAProviderFailure() throws Exception {
        var time = new AtomicReference<>(Instant.parse("2026-12-02T02:00:00Z"));
        var clock = mock(Clock.class);
        when(clock.instant()).thenAnswer(call -> time.get());
        var page = mock(OfficialGoldPageClient.class);
        when(page.get(JAKARTA_SIGNATURE)).thenReturn(OfficialGoldParserTest.fixture("jakarta-signature"))
                .thenThrow(new GoldPriceUnavailableException("Sumber sedang tidak tersedia."));
        var service = service(page, clock);

        var fresh = service.latest();
        assertThat(fresh.cached()).isFalse();
        assertThat(fresh.snapshotId()).isPositive();
        assertThat(service.latest().cached()).isTrue();

        time.updateAndGet(now -> now.plusSeconds(901));
        var fallback = service.latest();
        assertThat(fallback.fallback()).isTrue();
        assertThat(fallback.warning()).contains("Jakarta Signature");
        assertThat(fallback.quote()).isEqualTo(fresh.quote());
        assertThat(fallback.snapshotId()).isEqualTo(fresh.snapshotId());
        assertThat(fallback.fetchedAt()).isEqualTo(fresh.fetchedAt());
        assertThat(service.latest()).isEqualTo(fallback);
        verify(page, times(2)).get(JAKARTA_SIGNATURE);

        var restarted = service(page, clock).latest();
        assertThat(restarted).isEqualTo(fallback);
        assertThat(repository.count()).isEqualTo(1);
    }

    @Test
    void savesOnlyChangedPublicationsAndReturnsNewOnesInOrder() throws Exception {
        var time = new AtomicReference<>(Instant.parse("2026-12-02T02:00:00Z"));
        var clock = mock(Clock.class);
        when(clock.instant()).thenAnswer(call -> time.get());
        var page = mock(OfficialGoldPageClient.class);
        var initial = OfficialGoldParserTest.fixture("jakarta-signature");
        var changed = org.jsoup.Jsoup.parse(initial.html().replace("1.850.000", "1.890.000"));
        var newDate = org.jsoup.Jsoup.parse(changed.html().replace("2 Desember", "3 Desember"));
        when(page.get(JAKARTA_SIGNATURE)).thenReturn(initial, initial, changed, newDate, initial);
        var service = service(page, clock);

        var firstId = service.latest().snapshotId();
        time.updateAndGet(now -> now.plusSeconds(901));
        assertThat(service.latest().snapshotId()).isEqualTo(firstId);
        time.updateAndGet(now -> now.plusSeconds(901));
        var changedId = service.latest().snapshotId();
        time.updateAndGet(now -> now.plusSeconds(901));
        var newDateId = service.latest().snapshotId();
        time.updateAndGet(now -> now.plusSeconds(901));
        assertThat(service.latest().fallback()).isTrue();

        var publications = service.publications(firstId);
        assertThat(publications.hasMore()).isFalse();
        assertThat(publications.items()).extracting(item -> item.id()).containsExactly(changedId, newDateId);
        assertThat(publications.items().getLast().publishedDate()).isEqualTo(LocalDate.of(2026, 12, 3));
        assertThat(service.publications(newDateId).items()).isEmpty();
    }

    @Test
    void rejectsPublicationsDatedInTheFutureSoLaterUpdatesKeepWorking() throws Exception {
        var time = new AtomicReference<>(Instant.parse("2026-12-02T02:00:00Z"));
        var clock = mock(Clock.class);
        when(clock.instant()).thenAnswer(call -> time.get());
        var page = mock(OfficialGoldPageClient.class);
        var today = OfficialGoldParserTest.fixture("jakarta-signature");
        var wrongYear = org.jsoup.Jsoup.parse(today.html().replace("2 Desember 2026", "2 Desember 2027"));
        var tomorrow = org.jsoup.Jsoup.parse(today.html().replace("2 Desember 2026", "3 Desember 2026"));
        when(page.get(JAKARTA_SIGNATURE)).thenReturn(today, wrongYear, tomorrow);
        var service = service(page, clock);

        var first = service.latest();
        time.updateAndGet(now -> now.plusSeconds(901));
        assertThat(service.latest().fallback()).isTrue();
        assertThat(repository.count()).isEqualTo(1);

        time.updateAndGet(now -> now.plusSeconds(86_400));
        var updated = service.latest();
        assertThat(updated.fallback()).isFalse();
        assertThat(updated.snapshotId()).isGreaterThan(first.snapshotId());
    }

    @Test
    void readersKeepTheStoredPriceWhileAnotherRequestReadsTheSource() throws Exception {
        var time = new AtomicReference<>(Instant.parse("2026-12-02T02:00:00Z"));
        var clock = mock(Clock.class);
        when(clock.instant()).thenAnswer(call -> time.get());
        var page = mock(OfficialGoldPageClient.class);
        var document = OfficialGoldParserTest.fixture("jakarta-signature");
        var sourceIsBeingRead = new CountDownLatch(1);
        var sourceMayAnswer = new CountDownLatch(1);
        when(page.get(JAKARTA_SIGNATURE)).thenReturn(document).thenAnswer(call -> {
            sourceIsBeingRead.countDown();
            assertThat(sourceMayAnswer.await(10, TimeUnit.SECONDS)).isTrue();
            return document;
        });
        var service = service(page, clock);
        var first = service.latest();
        time.updateAndGet(now -> now.plusSeconds(901));

        var refresh = CompletableFuture.supplyAsync(service::latest);
        assertThat(sourceIsBeingRead.await(10, TimeUnit.SECONDS)).isTrue();
        var meanwhile = CompletableFuture.supplyAsync(service::latest).get(5, TimeUnit.SECONDS);
        assertThat(meanwhile.cached()).isTrue();
        assertThat(meanwhile.fetchedAt()).isEqualTo(first.fetchedAt());

        sourceMayAnswer.countDown();
        assertThat(refresh.get(10, TimeUnit.SECONDS).fetchedAt()).isAfter(first.fetchedAt());
        verify(page, times(2)).get(JAKARTA_SIGNATURE);
    }

    private JewelryBuybackService service(OfficialGoldPageClient page, Clock clock) {
        return new JewelryBuybackService(page, new OfficialGoldParser(), repository,
                new ObjectMapper().findAndRegisterModules(), clock, Duration.ofMinutes(15), Duration.ofMinutes(2));
    }
}

package id.aurumkala.service.goldprice;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static id.aurumkala.service.goldprice.OfficialGoldParserTest.fixture;

import java.time.*;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import id.aurumkala.model.goldprice.*;
import id.aurumkala.repository.goldprice.OfficialGoldSnapshotRepository;

class OfficialGoldPriceServiceTest {
    private final Instant now = Instant.parse("2026-09-05T12:00:00Z");
    private final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
    private final OfficialGoldParser parser = new OfficialGoldParser();
    private OfficialGoldPageClient pages;
    private OfficialGoldSnapshotRepository repository;
    private OfficialGoldPriceService service;

    @BeforeEach
    void setUp() {
        pages = mock(OfficialGoldPageClient.class);
        repository = mock(OfficialGoldSnapshotRepository.class);
        service = new OfficialGoldPriceService(pages, parser, repository, mapper,
                Clock.fixed(now, ZoneOffset.UTC), Duration.ofMinutes(15));
    }

    private OfficialGoldSnapshot stored(Instant fetchedAt) throws Exception {
        return OfficialGoldSnapshot.builder().brand(OfficialGoldBrand.UBS).fetchedAt(fetchedAt)
                .quoteJson(mapper.writeValueAsString(parser.ubs(fixture("ubs")))).build();
    }

    @Test
    void recentOfficialSnapshotAvoidsRepeatedRequestsToThePublisher() throws Exception {
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS))
                .thenReturn(Optional.of(stored(now.minusSeconds(30))));
        var result = service.latest(OfficialGoldBrand.UBS);
        assertThat(result.cached()).isTrue();
        assertThat(result.fallback()).isFalse();
        assertThat(result.fetchedAt()).isEqualTo(now.minusSeconds(30));
        verifyNoInteractions(pages);
    }

    @Test
    void explicitRefreshBypassesARecentCachedSnapshot() throws Exception {
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS))
                .thenReturn(Optional.of(stored(now.minusSeconds(30))));
        when(pages.get(OfficialGoldPageClient.UBS)).thenReturn(fixture("ubs"));
        when(repository.save(any())).thenAnswer(call -> call.getArgument(0));

        var result = service.refresh(OfficialGoldBrand.UBS);

        assertThat(result.cached()).isFalse();
        assertThat(result.fallback()).isFalse();
        assertThat(result.fetchedAt()).isEqualTo(now);
        verify(pages).get(OfficialGoldPageClient.UBS);
        verify(repository).save(any(OfficialGoldSnapshot.class));
    }

    @Test
    void failedRefreshPreservesOriginalTimestampAndOfficialSource() throws Exception {
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS))
                .thenReturn(Optional.of(stored(now.minusSeconds(3600))));
        when(pages.get(OfficialGoldPageClient.UBS)).thenThrow(new GoldPriceUnavailableException("offline"));
        var result = service.latest(OfficialGoldBrand.UBS);
        assertThat(result.fallback()).isTrue();
        assertThat(result.fetchedAt()).isEqualTo(now.minusSeconds(3600));
        assertThat(result.quote().brand()).isEqualTo(OfficialGoldBrand.UBS);
        assertThat(result.warning()).contains("bukan pembaruan harga");
        verify(repository, never()).save(any());
    }

    @Test
    void firstFetchPersistsAnExactOfficialQuoteInItsOwnHistory() throws Exception {
        when(pages.get(OfficialGoldPageClient.UBS)).thenReturn(fixture("ubs"));
        when(repository.save(any())).thenAnswer(call -> call.getArgument(0));
        var result = service.latest(OfficialGoldBrand.UBS);
        assertThat(result.quote().prices().get(4).sellPrice()).isEqualByComparingTo("2553500");
        assertThat(result.fetchedAt()).isEqualTo(now);
        assertThat(result.cached()).isFalse();
        assertThat(result.fallback()).isFalse();
        verify(repository).save(argThat(snapshot -> snapshot.getBrand() == OfficialGoldBrand.UBS));
    }

    @Test
    void unavailableBrandDoesNotFallBackToAnotherBrandOrSpotEstimates() {
        when(pages.get(OfficialGoldPageClient.ANTAM_SELL)).thenThrow(new GoldPriceUnavailableException("offline"));
        assertThatThrownBy(() -> service.latest(OfficialGoldBrand.ANTAM))
                .isInstanceOf(GoldPriceUnavailableException.class).hasMessageContaining("ANTAM");
        verify(repository).findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.ANTAM);
        verify(repository, never()).findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS);
        verify(repository, never()).save(any());
    }

    @Test
    void changedPageFormatUsesOnlyPreviouslyVerifiedOfficialData() throws Exception {
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS))
                .thenReturn(Optional.of(stored(now.minusSeconds(3600))));
        when(pages.get(OfficialGoldPageClient.UBS)).thenReturn(org.jsoup.Jsoup.parse("<html>Unavailable</html>"));
        assertThat(service.latest(OfficialGoldBrand.UBS).fallback()).isTrue();
    }

    @Test
    void repeatedPublicReadsUseFailureCooldownInsteadOfHammeringThePublisher() throws Exception {
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS))
                .thenReturn(Optional.of(stored(now.minusSeconds(3600))));
        when(pages.get(OfficialGoldPageClient.UBS))
                .thenThrow(new GoldPriceUnavailableException("offline"));

        assertThat(service.latest(OfficialGoldBrand.UBS).fallback()).isTrue();
        assertThat(service.latest(OfficialGoldBrand.UBS).fallback()).isTrue();

        verify(pages, times(1)).get(OfficialGoldPageClient.UBS);
    }

    @Test
    void failureCooldownAlsoProtectsThePublisherBeforeTheFirstSnapshotExists() {
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS))
                .thenReturn(Optional.empty());
        when(pages.get(OfficialGoldPageClient.UBS))
                .thenThrow(new GoldPriceUnavailableException("offline"));

        assertThatThrownBy(() -> service.latest(OfficialGoldBrand.UBS))
                .isInstanceOf(GoldPriceUnavailableException.class);
        assertThatThrownBy(() -> service.latest(OfficialGoldBrand.UBS))
                .isInstanceOf(GoldPriceUnavailableException.class);

        verify(pages, times(1)).get(OfficialGoldPageClient.UBS);
    }

    @Test
    void brandMismatchInStoredPayloadIsRejected() throws Exception {
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.ANTAM))
                .thenReturn(Optional.of(stored(now.minusSeconds(30))));
        assertThatThrownBy(() -> service.latest(OfficialGoldBrand.ANTAM))
                .isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void galeri24IsStoredUnderItsOwnSourceAndNeverAsTheOfficialAntamPrice() throws Exception {
        when(pages.get(OfficialGoldPageClient.GALERI24)).thenReturn(fixture("galeri24"));
        when(repository.save(any())).thenAnswer(call -> call.getArgument(0));

        var result = service.latest(OfficialGoldBrand.ANTAM_GALERI24);

        assertThat(result.quote().brand()).isEqualTo(OfficialGoldBrand.ANTAM_GALERI24);
        assertThat(result.quote().priceType()).isEqualTo("retailer");
        verify(repository).save(argThat(snapshot -> snapshot.getBrand() == OfficialGoldBrand.ANTAM_GALERI24));
        verify(repository, never()).findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.ANTAM);
    }

    @Test
    void snapshotsThatStillContainTheRemovedManualEntryFieldAreReadable() throws Exception {
        var snapshot = stored(now.minusSeconds(30));
        snapshot.setQuoteJson(snapshot.getQuoteJson().replaceFirst("}$", ",\"manualEntry\":false}"));
        when(repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS)).thenReturn(Optional.of(snapshot));

        assertThat(snapshot.getQuoteJson()).endsWith(",\"manualEntry\":false}");
        assertThat(service.latest(OfficialGoldBrand.UBS).quote().prices()).isNotEmpty();
    }

    @Test
    void invalidPaginationNeverQueriesTheDatabase() {
        assertThatThrownBy(() -> service.history(OfficialGoldBrand.UBS, -1, 10)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.history(OfficialGoldBrand.UBS, 0, 101)).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(repository);
    }
}

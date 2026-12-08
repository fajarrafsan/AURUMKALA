package id.aurumkala.scheduler;

import static org.mockito.Mockito.*;

import java.time.Instant;

import org.junit.jupiter.api.Test;

import id.aurumkala.dto.goldprice.OfficialGoldResponse;
import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.service.goldprice.GoldPriceUnavailableException;
import id.aurumkala.service.goldprice.OfficialGoldPriceService;

class OfficialGoldPriceSchedulerTest {

    @Test
    void aFailedPublisherDoesNotPreventTheOtherPublisherFromRefreshing() {
        OfficialGoldPriceService service = mock(OfficialGoldPriceService.class);
        doThrow(new GoldPriceUnavailableException("Galeri 24 sedang tidak tersedia"))
                .when(service).refresh(OfficialGoldBrand.ANTAM_GALERI24);
        when(service.refresh(OfficialGoldBrand.UBS))
                .thenReturn(new OfficialGoldResponse(null, Instant.EPOCH, false, false, null));

        new OfficialGoldPriceScheduler(service).refreshOfficialPrices();

        var ordered = inOrder(service);
        ordered.verify(service).refresh(OfficialGoldBrand.ANTAM_GALERI24);
        ordered.verify(service).refresh(OfficialGoldBrand.UBS);
        verify(service, never()).refresh(OfficialGoldBrand.ANTAM);
    }
}

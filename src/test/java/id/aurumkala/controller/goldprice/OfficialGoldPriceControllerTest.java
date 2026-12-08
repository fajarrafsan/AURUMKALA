package id.aurumkala.controller.goldprice;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.dto.goldprice.OfficialGoldResponse;
import id.aurumkala.service.goldprice.*;

class OfficialGoldPriceControllerTest {
    private OfficialGoldPriceService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        service = mock(OfficialGoldPriceService.class);
        mvc = MockMvcBuilders.standaloneSetup(new OfficialGoldPriceController(service)).build();
    }

    @Test
    void defaultsToAntamAndAcceptsUbsCaseInsensitively() throws Exception {
        when(service.latest(any())).thenReturn(new OfficialGoldResponse(null, java.time.Instant.EPOCH, false, false, null));
        mvc.perform(get("/gold-price/latest")).andExpect(status().isOk());
        mvc.perform(get("/gold-price/latest?brand=ubs")).andExpect(status().isOk());
        verify(service).latest(OfficialGoldBrand.ANTAM);
        verify(service).latest(OfficialGoldBrand.UBS);
    }

    @Test
    void formerExternalPathNowResolvesToOfficialSource() throws Exception {
        when(service.latest(any())).thenReturn(new OfficialGoldResponse(null, java.time.Instant.EPOCH, false, false, null));
        mvc.perform(get("/gold-price/fetch-external?brand=UBS")).andExpect(status().isOk());
        verify(service).latest(OfficialGoldBrand.UBS);
    }

    @Test
    void galeri24PriceIsNotAnnouncedAsAnOfficialAntamPrice() throws Exception {
        when(service.latest(OfficialGoldBrand.ANTAM_GALERI24))
                .thenReturn(new OfficialGoldResponse(null, java.time.Instant.EPOCH, false, false, null));
        mvc.perform(get("/gold-price/latest?brand=antam_galeri24")).andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Harga Antam di Galeri 24 berhasil diambil"));
    }

    @Test
    void unknownBrandsAreBadRequests() throws Exception {
        mvc.perform(get("/gold-price/latest?brand=OTHER")).andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }

    @Test
    void malformedPageNumbersAreBadRequests() throws Exception {
        mvc.perform(get("/gold-price/history?page=bad")).andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }

    @Test
    void officialSourceFailureWithoutHistoryIs503() throws Exception {
        when(service.latest(any())).thenThrow(new GoldPriceUnavailableException("Sumber resmi belum tersedia"));
        mvc.perform(get("/gold-price/latest")).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.success").value(false));
    }

    @Test
    void databaseErrorsAreNotLeakedToClients() throws Exception {
        when(service.latest(any())).thenThrow(new IllegalStateException("private database details"));
        mvc.perform(get("/gold-price/latest")).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.message").value("Gagal menyiapkan data harga resmi."));
    }

    @Test
    void historyHasAStablePaginationContract() throws Exception {
        when(service.history(OfficialGoldBrand.UBS, 0, 10)).thenReturn(
                new org.springframework.data.domain.PageImpl<>(java.util.List.of(),
                        org.springframework.data.domain.PageRequest.of(0, 10), 0));
        mvc.perform(get("/gold-price/history?brand=UBS&page=0&size=10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.content").isArray())
                .andExpect(jsonPath("$.data.page").value(0))
                .andExpect(jsonPath("$.data.size").value(10))
                .andExpect(jsonPath("$.data.totalElements").value(0))
                .andExpect(jsonPath("$.data.totalPages").value(0))
                .andExpect(jsonPath("$.data.pageable").doesNotExist());
    }
}

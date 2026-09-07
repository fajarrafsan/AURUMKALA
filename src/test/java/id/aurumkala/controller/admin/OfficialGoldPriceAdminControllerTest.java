package id.aurumkala.controller.admin;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Instant;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import id.aurumkala.dto.goldprice.OfficialGoldResponse;
import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.service.goldprice.GoldPriceUnavailableException;
import id.aurumkala.service.goldprice.OfficialGoldPriceService;

class OfficialGoldPriceAdminControllerTest {
    private OfficialGoldPriceService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        service = mock(OfficialGoldPriceService.class);
        mvc = MockMvcBuilders.standaloneSetup(new OfficialGoldPriceAdminController(service)).build();
    }

    @Test
    void refreshAcceptsBrandCaseInsensitively() throws Exception {
        when(service.refresh(OfficialGoldBrand.UBS))
                .thenReturn(new OfficialGoldResponse(null, Instant.EPOCH, false, false, null));

        mvc.perform(post("/admin/api/gold-price/refresh?brand=ubs")
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.message").value("Harga resmi UBS berhasil disinkronkan"));
        verify(service).refresh(OfficialGoldBrand.UBS);
    }

    @Test
    void fallbackIsClearlyReportedAsUnsynchronised() throws Exception {
        when(service.refresh(OfficialGoldBrand.ANTAM))
                .thenReturn(new OfficialGoldResponse(null, Instant.EPOCH, true, true, "data terakhir"));

        mvc.perform(post("/admin/api/gold-price/refresh?brand=ANTAM")
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fallback").value(true))
                .andExpect(jsonPath("$.message")
                        .value("Sumber resmi tidak tersedia; data terakhir tetap digunakan"));
    }

    @Test
    void invalidBrandIsRejectedBeforeCallingTheService() throws Exception {
        mvc.perform(post("/admin/api/gold-price/refresh?brand=OTHER")
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(service);
    }

    @Test
    void sourceFailureWithoutHistoryIsServiceUnavailable() throws Exception {
        when(service.refresh(OfficialGoldBrand.ANTAM))
                .thenThrow(new GoldPriceUnavailableException("Sumber resmi belum tersedia"));

        mvc.perform(post("/admin/api/gold-price/refresh?brand=ANTAM")
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.success").value(false));
    }

    @Test
    void refreshRequiresTheDashboardRequestHeader() throws Exception {
        mvc.perform(post("/admin/api/gold-price/refresh?brand=ANTAM"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));
        verifyNoInteractions(service);
    }
}

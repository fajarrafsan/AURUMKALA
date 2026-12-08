package id.aurumkala.controller.goldprice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.view;

import java.time.Instant;
import java.util.ArrayList;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import com.fasterxml.jackson.databind.ObjectMapper;

import id.aurumkala.dto.goldprice.OfficialGoldResponse;
import id.aurumkala.service.goldprice.OfficialGoldPriceService;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class OfficialGoldPriceAdminSecurityTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private OfficialGoldPriceService service;

    @BeforeEach
    void response() {
        when(service.refresh(any()))
                .thenReturn(new OfficialGoldResponse(null, Instant.EPOCH, false, false, null));
    }

    @Test
    void anonymousDashboardRequestIsSentToLogin() throws Exception {
        mvc.perform(get("/admin/harga-emas"))
                .andExpect(status().isFound())
                .andExpect(redirectedUrl("/auth/login"));
    }

    @Test
    void logoAndBrowserIconsAreAvailableOnTheLoginPage() throws Exception {
        for (String path : new String[] {"/images/logo.svg", "/favicon.svg", "/favicon.ico", "/apple-touch-icon.png"}) {
            mvc.perform(get(path)).andExpect(status().isOk());
        }
    }

    @Test
    void anonymousRefreshWithCsrfReturnsJsonUnauthorized() throws Exception {
        SessionToken sessionToken = newSessionToken();

        mvc.perform(post("/admin/api/gold-price/refresh?brand=ANTAM")
                        .session(sessionToken.session())
                        .header(sessionToken.csrf().getHeaderName(), sessionToken.csrf().getToken())
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isUnauthorized())
                .andExpect(content().contentTypeCompatibleWith("application/json"));
    }

    @Test
    void adminCanOpenDashboardAndRefreshWithCsrfProtection() throws Exception {
        SessionToken sessionToken = loginAsAdmin();

        mvc.perform(get("/admin/harga-emas").session(sessionToken.session()))
                .andExpect(status().isOk())
                .andExpect(view().name("html/admin/harga-emas"));

        mvc.perform(post("/admin/api/gold-price/refresh?brand=ANTAM")
                        .session(sessionToken.session())
                        .header(sessionToken.csrf().getHeaderName(), sessionToken.csrf().getToken())
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isOk());
    }

    @Test
    void loggedInAdminRefreshRejectsMissingCsrfToken() throws Exception {
        SessionToken sessionToken = loginAsAdmin();

        mvc.perform(post("/admin/api/gold-price/refresh?brand=ANTAM")
                        .session(sessionToken.session())
                        .header("X-Requested-With", "XMLHttpRequest"))
                .andExpect(status().isForbidden());
    }

    @Test
    void openApiOnlyPublishesGoldMonitorRoutes() throws Exception {
        MvcResult result = mvc.perform(get("/v3/api-docs/harga-emas-resmi"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith("application/json"))
                .andReturn();

        var documentedPaths = new ArrayList<String>();
        objectMapper.readTree(result.getResponse().getContentAsString())
                .path("paths").fieldNames().forEachRemaining(documentedPaths::add);

        assertThat(documentedPaths)
                .contains("/gold-price/latest", "/gold-price/history", "/admin/api/gold-price/refresh")
                .allMatch(path -> path.startsWith("/gold-price")
                        || path.startsWith("/admin/api/gold-price"));
    }

    private SessionToken loginAsAdmin() throws Exception {
        SessionToken sessionToken = newSessionToken();
        mvc.perform(post("/auth/login")
                        .session(sessionToken.session())
                        .param("username", "admin")
                        .param("password", "test-admin-password")
                        .param(sessionToken.csrf().getParameterName(), sessionToken.csrf().getToken()))
                .andExpect(status().isFound())
                .andExpect(redirectedUrl("/admin/harga-emas"));

        MvcResult dashboard = mvc.perform(get("/admin/harga-emas").session(sessionToken.session()))
                .andExpect(status().isOk())
                .andExpect(view().name("html/admin/harga-emas"))
                .andReturn();
        CsrfToken refreshedCsrf = (CsrfToken) dashboard.getRequest().getAttribute("_csrf");
        assertThat(refreshedCsrf).isNotNull();
        return new SessionToken(sessionToken.session(), refreshedCsrf);
    }

    private SessionToken newSessionToken() throws Exception {
        MvcResult result = mvc.perform(get("/auth/login"))
                .andExpect(status().isOk())
                .andReturn();
        CsrfToken csrf = (CsrfToken) result.getRequest().getAttribute("_csrf");
        MockHttpSession session = (MockHttpSession) result.getRequest().getSession(false);
        assertThat(csrf).isNotNull();
        assertThat(session).isNotNull();
        return new SessionToken(session, csrf);
    }

    private record SessionToken(MockHttpSession session, CsrfToken csrf) {
    }
}

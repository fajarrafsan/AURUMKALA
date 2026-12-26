package id.aurumkala.controller.goldprice;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;

/** Memakai server sungguhan karena pengalihan galat ke /error tidak terjadi di MockMvc. */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class PublicApiErrorTest {
    private static final String DEVICE = "Bearer 11657b4a-51e3-4c18-8ab6-23fdf7e2cda3";

    @LocalServerPort
    private int port;

    private final HttpClient client = HttpClient.newHttpClient();

    @Test
    void publicApiErrorsAreAnsweredInsteadOfRedirectingToTheLoginPage() throws Exception {
        var response = send(request("/gold-price/history?brand=UBS").header("Accept", "text/csv").GET());
        assertThat(response.statusCode()).isBetween(400, 599);
        assertThat(response.headers().firstValue("Set-Cookie")).isEmpty();

        var unsupported = send(request(JewelryPushController.PATH).header("Authorization", DEVICE)
                .header("Content-Type", "text/plain").PUT(BodyPublishers.ofString("{}")));
        assertThat(unsupported.statusCode()).isEqualTo(415);
        assertThat(unsupported.headers().firstValue("Content-Type").orElse("")).startsWith("application/json");
    }

    @Test
    void unknownPagesStillRequireLogin() throws Exception {
        assertThat(send(request("/admin/harga-emas").GET()).statusCode()).isEqualTo(302);
        assertThat(send(request("/tidak-ada").GET()).statusCode()).isEqualTo(302);
    }

    @Test
    void hugeHistoryPageIsABadRequest() throws Exception {
        assertThat(send(request("/gold-price/history?brand=UBS&page=2147483647&size=100").GET()).statusCode()).isEqualTo(400);
    }

    @Test
    void oversizedOrUnsizedPushRegistrationIsRejectedBeforeItIsRead() throws Exception {
        var large = send(push(BodyPublishers.ofString("{\"targets\":[" + "{},".repeat(8_000) + "{}]}")));
        assertThat(large.statusCode()).isEqualTo(413);
        assertThat(large.body()).contains("terlalu besar");

        var chunked = send(push(BodyPublishers.ofInputStream(() -> new java.io.ByteArrayInputStream("{}".getBytes()))));
        assertThat(chunked.statusCode()).isEqualTo(411);

        assertThat(send(push(BodyPublishers.ofString("{\"expoPushToken\":\"salah\",\"targets\":[]}"))).statusCode()).isEqualTo(400);
    }

    private HttpRequest.Builder push(HttpRequest.BodyPublisher body) {
        return request(JewelryPushController.PATH).header("Authorization", DEVICE)
                .header("Content-Type", "application/json").PUT(body);
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path));
    }

    private HttpResponse<String> send(HttpRequest.Builder request) throws Exception {
        return client.send(request.build(), BodyHandlers.ofString());
    }
}

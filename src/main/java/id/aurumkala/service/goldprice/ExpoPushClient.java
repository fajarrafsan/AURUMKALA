package id.aurumkala.service.goldprice;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@Component
class ExpoPushClient {
    static final String CHANNEL_ID = "jewelry-buyback-targets";
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
    private final ObjectMapper mapper;
    private final String baseUrl;
    private final String accessToken;

    ExpoPushClient(ObjectMapper mapper,
            @Value("${gold.price.jewelry.push.expo-url:https://exp.host/--/api/v2/push}") String baseUrl,
            @Value("${gold.price.jewelry.push.access-token:}") String accessToken) {
        this.mapper = mapper;
        this.baseUrl = baseUrl.strip().replaceAll("/+$", "");
        this.accessToken = accessToken.strip();
    }

    List<Result> send(List<Message> messages) {
        JsonNode data = post("/send", messages);
        if (!data.isArray() || data.size() != messages.size()) throw new PushException(true);
        var results = new ArrayList<Result>(data.size());
        for (JsonNode ticket : data) {
            Result result = result(ticket);
            if (result.ok() && result.ticketId().isBlank()) throw new PushException(true);
            results.add(result);
        }
        return results;
    }

    Map<String, Result> receipts(List<String> ids) {
        JsonNode data = post("/getReceipts", Map.of("ids", ids));
        if (!data.isObject()) throw new PushException(true);
        var results = new HashMap<String, Result>();
        for (var id : ids) {
            if (data.hasNonNull(id)) results.put(id, result(data.get(id)));
        }
        return results;
    }

    private JsonNode post(String route, Object payload) {
        try {
            var builder = HttpRequest.newBuilder(URI.create(baseUrl + route)).timeout(Duration.ofSeconds(6))
                    .header("Accept", "application/json").header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(mapper.writeValueAsBytes(payload)));
            if (!accessToken.isBlank()) builder.header("Authorization", "Bearer " + accessToken);
            var response = http.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
            int status = response.statusCode();
            if (status < 200 || status >= 300) {
                // Kredensial dapat diperbaiki selama pengiriman masih dalam antrean.
                throw new PushException(status == 401 || status == 403 || status == 408 || status == 429 || status >= 500);
            }
            JsonNode responseBody = mapper.readTree(response.body());
            if (responseBody == null) throw new PushException(true);
            return responseBody.path("data");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new PushException(true);
        } catch (IOException ex) {
            throw new PushException(true);
        }
    }

    private static Result result(JsonNode node) {
        return switch (node.path("status").asText()) {
            case "ok" -> new Result(true, node.path("id").asText(), "");
            case "error" -> new Result(false, "", node.path("details").path("error").asText());
            default -> throw new PushException(true);
        };
    }

    record Result(boolean ok, String ticketId, String error) { }

    record Message(String to, String title, String body, String channelId, String priority,
            String sound, int ttl, String collapseId, String tag, Map<String, String> data) { }

    static final class PushException extends RuntimeException {
        private final boolean retryable;

        PushException(boolean retryable) {
            this.retryable = retryable;
        }

        boolean retryable() {
            return retryable;
        }
    }
}

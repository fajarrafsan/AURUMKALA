package id.aurumkala.dto.goldprice;

import java.time.Instant;

public record OfficialGoldResponse(OfficialGoldQuote quote, Instant fetchedAt,
        boolean cached, boolean fallback, String warning) { }

package id.aurumkala.dto.goldprice;

import java.time.Instant;

public record JewelryBuybackResponse(JewelryBuybackQuote quote, long snapshotId, Instant fetchedAt,
        boolean cached, boolean fallback, String warning) { }

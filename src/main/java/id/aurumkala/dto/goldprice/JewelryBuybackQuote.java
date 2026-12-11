package id.aurumkala.dto.goldprice;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public record JewelryBuybackQuote(String sourceName, String sourceUrl, String currency,
        LocalDate publishedDate, List<Price> prices) {
    public record Price(String karat, BigDecimal buybackPricePerGram) { }
}

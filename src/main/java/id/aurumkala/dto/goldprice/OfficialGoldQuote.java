package id.aurumkala.dto.goldprice;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import id.aurumkala.model.goldprice.OfficialGoldBrand;

/** Published denomination prices. No spot-price conversion, markup, or rounding. */
// Snapshot lama masih memuat manualEntry, yang sudah tidak dipakai.
@JsonIgnoreProperties(ignoreUnknown = true)
public record OfficialGoldQuote(
        OfficialGoldBrand brand, String currency, String purity, String priceType,
        String sourceName, List<String> sourceUrls, String location, String productSeries,
        LocalDate sellPublishedDate, LocalDate buybackPublishedDate,
        @com.fasterxml.jackson.annotation.JsonFormat(shape = com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING,
            without = com.fasterxml.jackson.annotation.JsonFormat.Feature.ADJUST_DATES_TO_CONTEXT_TIME_ZONE)
        OffsetDateTime buybackPublishedAt, String taxLabel,
        BigDecimal buybackPricePerGram, List<Denomination> prices) {

    public record Denomination(BigDecimal weightGrams, BigDecimal sellPrice,
            BigDecimal sellPriceWithTax, BigDecimal buybackPrice) { }
}

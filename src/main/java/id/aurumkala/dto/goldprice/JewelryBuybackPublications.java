package id.aurumkala.dto.goldprice;

import java.time.LocalDate;
import java.util.List;

public record JewelryBuybackPublications(List<Publication> items, boolean hasMore) {
    public record Publication(long id, LocalDate publishedDate, List<JewelryBuybackQuote.Price> prices) { }
}

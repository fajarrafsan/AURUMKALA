package id.aurumkala.service.goldprice;

import static org.assertj.core.api.Assertions.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.junit.jupiter.api.Test;

class OfficialGoldParserTest {
    private final OfficialGoldParser parser = new OfficialGoldParser();

    @Test
    void jakartaSignatureUsesPublishedRupiahPerGramAndDeduplicatesResponsiveRows() throws Exception {
        var quote = parser.jakartaSignature(fixture("jakarta-signature"));
        assertThat(quote.publishedDate()).isEqualTo(LocalDate.of(2026, 12, 2));
        assertThat(quote.prices()).extracting("karat").containsExactly("18K", "22K", "24K+");
        assertThat(quote.prices().get(0).buybackPricePerGram()).isEqualByComparingTo("1500000");
        assertThat(quote.prices().get(1).buybackPricePerGram()).isEqualByComparingTo("1850000");
    }

    @Test
    void jakartaSignatureRejectsConflictingPricesAndIncompleteTables() throws Exception {
        var conflicting = fixture("jakarta-signature");
        conflicting.getElementsContainingOwnText("Rp 1.850.000").last().text("Rp 1.810.000");
        assertThatThrownBy(() -> parser.jakartaSignature(conflicting)).isInstanceOf(GoldPriceUnavailableException.class);

        var incomplete = fixture("jakarta-signature");
        incomplete.getElementsContainingOwnText("Rp 1.850.000").forEach(cell -> cell.parent().remove());
        assertThatThrownBy(() -> parser.jakartaSignature(incomplete)).isInstanceOf(GoldPriceUnavailableException.class);
    }

    static Document fixture(String name) throws IOException {
        try (var input = OfficialGoldParserTest.class.getResourceAsStream("/official-gold/" + name + ".html")) {
            return Jsoup.parse(new String(input.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    @Test
    void antamKeepsExactDenominationPricesTaxColumnAndBuybackTimestamp() throws Exception {
        var result = parser.antam(fixture("antam-sell"), fixture("antam-buyback"));
        assertThat(result.prices()).hasSize(12);
        assertThat(result.prices().get(1).weightGrams()).isEqualByComparingTo("1");
        assertThat(result.prices().get(1).sellPrice()).isEqualByComparingTo("2640000");
        assertThat(result.prices().get(1).sellPriceWithTax()).isEqualByComparingTo("2646600");
        assertThat(result.prices().get(3).sellPriceWithTax()).isEqualByComparingTo("7824513");
        assertThat(result.prices().get(1).buybackPrice()).isNull();
        assertThat(result.buybackPricePerGram()).isEqualByComparingTo("2493000");
        assertThat(result.sellPublishedDate()).isEqualTo(LocalDate.of(2026, 9, 5));
        assertThat(result.buybackPublishedAt().toString()).isEqualTo("2026-09-05T08:28:30+07:00");
        assertThat(result.location()).contains("Pulo Gadung");
        assertThat(result.priceType()).isEqualTo("official");
    }

    @Test
    void ubsUsesCustomerBuyAndBuybackColumnsWithoutRoundingOrInventingAProviderTime() throws Exception {
        var result = parser.ubs(fixture("ubs"));
        assertThat(result.prices()).hasSize(13);
        var price = result.prices().get(4);
        assertThat(price.weightGrams()).isEqualByComparingTo("1");
        assertThat(price.sellPrice()).isEqualByComparingTo("2553500");
        assertThat(price.buybackPrice()).isEqualByComparingTo("2346000");
        assertThat(price.sellPriceWithTax()).isNull();
        assertThat(result.buybackPricePerGram()).isNull();
        assertThat(result.buybackPublishedAt()).isNull();
        assertThat(result.sellPublishedDate()).isEqualTo(LocalDate.of(2026, 9, 5));
        assertThat(result.productSeries()).isEqualTo("Tahun 2026");
        assertThat(result.location()).isNull();
    }

    @Test
    void ubsAcceptsEnglishAndIndonesianMonthNames() throws Exception {
        var doc = fixture("ubs");
        for (String date : new String[] {"08 December 2026", "08 Desember 2026"}) {
            doc.select("p").get(1).text(date);
            assertThat(parser.ubs(doc).sellPublishedDate()).isEqualTo(LocalDate.of(2026, 12, 8));
        }
    }

    @Test
    void galeri24ReadsOnlyTheRegularAntamSectionAndIsLabelledAsARetailer() throws Exception {
        var result = parser.galeri24Antam(fixture("galeri24"));
        assertThat(result.prices()).hasSize(9);
        assertThat(result.prices().get(1).weightGrams()).isEqualByComparingTo("1");
        assertThat(result.prices().get(1).sellPrice()).isEqualByComparingTo("2563000");
        assertThat(result.prices().get(1).buybackPrice()).isEqualByComparingTo("2238000");
        assertThat(result.prices().get(1).sellPriceWithTax()).isNull();
        assertThat(result.prices().get(8).weightGrams()).isEqualByComparingTo("100");
        assertThat(result.sellPublishedDate()).isEqualTo(LocalDate.of(2026, 12, 8));
        assertThat(result.priceType()).isEqualTo("retailer");
        assertThat(result.sourceName()).contains("Galeri 24");
    }

    @Test
    void galeri24SkipsUnavailableBarsButNeverTheOneGramReference() throws Exception {
        var doc = fixture("galeri24");
        doc.getElementById("ANTAM").getElementsContainingOwnText("Rp250.413.000").first().text("Rp0");
        doc.getElementById("ANTAM").getElementsContainingOwnText("Rp111.388.000").first().text("Rp0");
        var prices = parser.galeri24Antam(doc).prices();
        assertThat(prices).hasSize(8);
        assertThat(prices.get(7).buybackPrice()).isNull();

        doc.getElementById("ANTAM").getElementsContainingOwnText("Rp2.563.000").first().text("Rp0");
        assertThatThrownBy(() -> parser.galeri24Antam(doc)).isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void galeri24RejectsSwappedColumnsAndAMissingAntamSection() throws Exception {
        var swapped = fixture("galeri24");
        swapped.getElementById("ANTAM").getElementsContainingOwnText("Harga Jual").first().text("Harga Buyback");
        assertThatThrownBy(() -> parser.galeri24Antam(swapped)).isInstanceOf(GoldPriceUnavailableException.class);

        var missing = fixture("galeri24");
        missing.getElementById("ANTAM").remove();
        assertThatThrownBy(() -> parser.galeri24Antam(missing)).isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void ubsClockChangesDoNotChangePublicationMetadata() throws Exception {
        var doc = fixture("ubs");
        var original = parser.ubs(doc);
        doc.selectFirst("#clock").text("23:59:59 WIB");
        assertThat(parser.ubs(doc)).isEqualTo(original);
    }

    @Test
    void antamDuplicateWeightsCannotSilentlyOverrideStandardPrices() throws Exception {
        var sell = fixture("antam-sell");
        var row = sell.select("tr").get(2);
        row.after(row.clone());
        var buyback = fixture("antam-buyback");
        assertThatThrownBy(() -> parser.antam(sell, buyback)).isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void changedUbsHeaderIsRejectedInsteadOfReversingBuyAndSell() throws Exception {
        var doc = fixture("ubs");
        doc.select("tr.product-price td").get(1).text("Harga Jual");
        assertThatThrownBy(() -> parser.ubs(doc)).isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void challengePageIsNotAcceptedAsAZeroPrice() {
        assertThatThrownBy(() -> parser.ubs(Jsoup.parse("<h1>Checking your browser</h1>")))
                .isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void truncatedAntamTableIsRejectedEvenWhenOneGramStillExists() throws Exception {
        var sell = fixture("antam-sell");
        sell.select("tr").stream()
                .filter(row -> !row.select("td").isEmpty())
                .filter(row -> !row.select("td").first().text().equals("1 gr"))
                .forEach(org.jsoup.nodes.Element::remove);

        assertThatThrownBy(() -> parser.antam(sell, fixture("antam-buyback")))
                .isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void truncatedUbsTableIsRejectedEvenWhenOneGramStillExists() throws Exception {
        var doc = fixture("ubs");
        doc.select("tbody tr").stream()
                .filter(row -> !row.select("td").first().text().equals("1 Gram"))
                .forEach(org.jsoup.nodes.Element::remove);

        assertThatThrownBy(() -> parser.ubs(doc))
                .isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void missingBuybackDoesNotProduceAMadeUpPercentageOfRetail() throws Exception {
        var sell = fixture("antam-sell");
        assertThatThrownBy(() -> parser.antam(sell, Jsoup.parse("<html></html>")))
                .isInstanceOf(GoldPriceUnavailableException.class);
    }

    @Test
    void invalidPublicationDateIsNotReplacedWithToday() throws Exception {
        var doc = fixture("ubs");
        doc.select("p").get(1).text("35 September 2026");
        assertThatThrownBy(() -> parser.ubs(doc)).isInstanceOf(GoldPriceUnavailableException.class);
    }
}

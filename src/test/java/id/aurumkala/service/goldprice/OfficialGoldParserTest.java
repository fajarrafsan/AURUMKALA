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

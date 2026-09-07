package id.aurumkala.service.goldprice;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.stereotype.Component;
import id.aurumkala.dto.goldprice.OfficialGoldQuote;
import id.aurumkala.dto.goldprice.OfficialGoldQuote.Denomination;
import id.aurumkala.model.goldprice.OfficialGoldBrand;

@Component
public class OfficialGoldParser {
    private static final Pattern WEIGHT = Pattern.compile("([0-9]+(?:[.,][0-9]+)?)\\s*(?:gr|gram)", Pattern.CASE_INSENSITIVE);
    private static final DateTimeFormatter ANTAM_DATE = format("dd MMM uuuu", Locale.ENGLISH);
    private static final DateTimeFormatter ANTAM_TIME = format("dd MMM uuuu HH:mm:ss", Locale.ENGLISH);
    private static final DateTimeFormatter UBS_DATE = format("dd MMMM uuuu", Locale.forLanguageTag("id-ID"));
    private static final Set<BigDecimal> ANTAM_WEIGHTS = weights(
            "0.5", "1", "2", "3", "5", "10", "25", "50", "100", "250", "500", "1000");
    private static final Set<BigDecimal> UBS_WEIGHTS = weights(
            "0.05", "0.1", "0.25", "0.5", "1", "2", "3", "4", "5", "10", "25", "50", "100");

    public OfficialGoldQuote antam(Document sell, Document buyback) {
        try {
            String heading = sell.select("h2").stream().map(Element::text)
                    .filter(s -> s.startsWith("Harga Emas Hari Ini,")).findFirst().orElseThrow();
            LocalDate sellDate = LocalDate.parse(heading.substring(heading.indexOf(',') + 1).strip(), ANTAM_DATE);
            Element table = sell.select("table").stream()
                    .filter(t -> t.select("th").stream().anyMatch(h -> h.text().equals("Emas Batangan")))
                    .findFirst().orElseThrow();
            var header = table.select("tr").first().select("th");
            require(header.size() == 3 && header.get(0).text().equals("Berat")
                    && header.get(1).text().equals("Harga Dasar") && header.get(2).text().contains("Pajak"));
            List<Denomination> prices = new ArrayList<>();
            boolean standard = false;
            for (Element row : table.select("tr")) {
                var cells = row.select("td");
                if (cells.isEmpty()) {
                    if (row.select("th[colspan]").size() > 0) {
                        standard = row.text().equals("Emas Batangan");
                    }
                    continue;
                }
                if (!standard) continue;
                require(cells.size() == 3);
                BigDecimal base = rupiah(cells.get(1).text());
                BigDecimal withTax = rupiah(cells.get(2).text());
                require(withTax.compareTo(base) >= 0);
                prices.add(new Denomination(weight(cells.get(0).text()), base, withTax, null));
            }
            validatePrices(prices, ANTAM_WEIGHTS);
            Element buybackRow = buyback.select(".chart-info .ci-child").stream()
                    .filter(row -> row.select(".title").text().equals("Harga Buyback:")).findFirst().orElseThrow();
            BigDecimal buybackPerGram = rupiah(buybackRow.select(".value .text").text());
            String update = buyback.selectFirst(".chart-info .value.update .text").text();
            var buybackAt = LocalDateTime.parse(update, ANTAM_TIME).atZone(ZoneId.of("Asia/Jakarta")).toOffsetDateTime();
            String location = sell.select(".quick-change-location span.text").stream().map(Element::text)
                    .filter(text -> text.startsWith("BELM")).findFirst().orElseThrow();
            return new OfficialGoldQuote(OfficialGoldBrand.ANTAM, "IDR", "999.9", "official",
                    "ANTAM Logam Mulia", List.of(OfficialGoldPageClient.ANTAM_SELL, OfficialGoldPageClient.ANTAM_BUYBACK),
                    location, "Emas Batangan", sellDate, buybackAt.toLocalDate(), buybackAt,
                    header.get(2).text(), buybackPerGram, List.copyOf(prices));
        } catch (RuntimeException ex) {
            throw invalid("ANTAM");
        }
    }

    public OfficialGoldQuote ubs(Document doc) {
        try {
            Element table = doc.select("table").stream()
                    .filter(t -> t.select("tr.product-price").text().contains("Buyback")).findFirst().orElseThrow();
            var header = table.select("tr.product-price td");
            require(header.size() == 3 && header.get(0).text().equals("Pecahan")
                    && header.get(1).text().equals("Harga Beli") && header.get(2).text().contains("Harga Jual")
                    && header.get(2).text().contains("Buyback"));
            String series = table.select("tr.product-variant").text();
            require(series.matches("Tahun [0-9]{4}"));
            // #clock is a running browser clock, NOT the publication time of these prices.
            Element dateLabel = doc.select("p").stream().filter(p -> p.text().equals("Date"))
                    .findFirst().orElseThrow();
            LocalDate date = LocalDate.parse(dateLabel.nextElementSibling().text(), UBS_DATE);
            List<Denomination> prices = new ArrayList<>();
            for (Element row : table.select("tbody tr")) {
                var cells = row.select("td");
                require(cells.size() == 3);
                prices.add(new Denomination(weight(cells.get(0).text()), rupiah(cells.get(1).text()),
                        null, rupiah(cells.get(2).text())));
            }
            validatePrices(prices, UBS_WEIGHTS);
            return new OfficialGoldQuote(OfficialGoldBrand.UBS, "IDR", "999.9", "official",
                    "UBS Lifestyle", List.of(OfficialGoldPageClient.UBS), null, series,
                    date, date, null, "Sesuai harga yang dipublikasikan UBS Lifestyle; rincian pajak tidak dicantumkan pada tabel.",
                    null, List.copyOf(prices));
        } catch (RuntimeException ex) {
            throw invalid("UBS");
        }
    }

    private static BigDecimal weight(String text) {
        var matcher = WEIGHT.matcher(text.strip());
        require(matcher.matches());
        BigDecimal value = new BigDecimal(matcher.group(1).replace(',', '.')).stripTrailingZeros();
        require(value.signum() > 0);
        return value.setScale(Math.max(0, value.scale()));
    }

    private static BigDecimal rupiah(String text) {
        String number = text.replace("Rp", "").replace("\u00a0", "").strip();
        require(number.matches("(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,3}(?:\\.[0-9]{3})+|[0-9]+)"));
        BigDecimal amount = new BigDecimal(number.replace(",", "").replace(".", ""));
        require(amount.signum() > 0);
        return amount;
    }

    private static void validatePrices(List<Denomination> prices, Set<BigDecimal> expectedWeights) {
        var weights = new HashSet<BigDecimal>();
        for (var price : prices) require(weights.add(price.weightGrams()));
        require(weights.equals(expectedWeights));
    }

    private static Set<BigDecimal> weights(String... values) {
        var result = new HashSet<BigDecimal>();
        for (String value : values) {
            BigDecimal weight = new BigDecimal(value).stripTrailingZeros();
            result.add(weight.setScale(Math.max(0, weight.scale())));
        }
        return Set.copyOf(result);
    }

    private static void require(boolean valid) {
        if (!valid) throw new IllegalArgumentException("Invalid official price table");
    }

    private static DateTimeFormatter format(String pattern, Locale locale) {
        return new DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern(pattern).toFormatter(locale)
                .withResolverStyle(java.time.format.ResolverStyle.STRICT);
    }

    private static GoldPriceUnavailableException invalid(String brand) {
        return new GoldPriceUnavailableException("Format harga resmi " + brand + " tidak dapat diverifikasi.");
    }
}

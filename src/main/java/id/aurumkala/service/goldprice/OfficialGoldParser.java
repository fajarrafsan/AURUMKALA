package id.aurumkala.service.goldprice;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.stereotype.Component;
import id.aurumkala.dto.goldprice.JewelryBuybackQuote;
import id.aurumkala.dto.goldprice.OfficialGoldQuote;
import id.aurumkala.dto.goldprice.OfficialGoldQuote.Denomination;
import id.aurumkala.model.goldprice.OfficialGoldBrand;

@Component
public class OfficialGoldParser {
    private static final Pattern WEIGHT = Pattern.compile("([0-9]+(?:[.,][0-9]+)?)\\s*(?:gr|gram)", Pattern.CASE_INSENSITIVE);
    private static final DateTimeFormatter ANTAM_DATE = format("dd MMM uuuu", Locale.ENGLISH);
    private static final DateTimeFormatter ANTAM_TIME = format("dd MMM uuuu HH:mm:ss", Locale.ENGLISH);
    // UBS menulis nama bulan dalam bahasa Inggris ("08 December 2026"); ejaan Indonesia tetap diterima.
    private static final List<DateTimeFormatter> UBS_DATES = List.of(
            format("dd MMMM uuuu", Locale.ENGLISH), format("dd MMMM uuuu", Locale.forLanguageTag("id-ID")));
    private static final Pattern GALERI24_UPDATED = Pattern.compile("Diperbarui \\p{L}+, (.+)");
    private static final DateTimeFormatter INDONESIAN_DATE = format("d MMMM uuuu", Locale.forLanguageTag("id-ID"));
    private static final Pattern JEWELRY_UPDATED = Pattern.compile("Terakhir diperba(?:ha)?rui (.+)", Pattern.CASE_INSENSITIVE);
    private static final Pattern JEWELRY_KARAT = Pattern.compile(
            "^(?:Emas\\s+)?((?:[1-9]|1[0-9]|2[0-4])K\\+?)\\s*(?:\\([^)]*\\))?$", Pattern.CASE_INSENSITIVE);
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
            throw invalid("ANTAM", ex);
        }
    }

    /** Harga emas Antam di Galeri 24. Bagian Retro, Batik, dan Non Pegadaian memiliki id sendiri dan tidak dibaca. */
    public OfficialGoldQuote galeri24Antam(Document doc) {
        try {
            Element section = doc.getElementById("ANTAM");
            require(section != null);
            require(section.getAllElements().stream().anyMatch(e -> e.ownText().equals("Harga ANTAM")));
            var updated = section.getAllElements().stream().map(e -> GALERI24_UPDATED.matcher(e.ownText()))
                    .filter(java.util.regex.Matcher::matches).findFirst().orElseThrow();
            LocalDate date = LocalDate.parse(updated.group(1).strip(), INDONESIAN_DATE);
            Element header = section.getAllElements().stream()
                    .filter(e -> e.children().eachText().equals(List.of("Berat", "Harga Jual", "Harga Buyback")))
                    .findFirst().orElseThrow();
            List<Denomination> prices = new ArrayList<>();
            for (Element row = header.nextElementSibling(); row != null; row = row.nextElementSibling()) {
                var cells = row.children();
                require(cells.size() == 3);
                BigDecimal sell = retailerPrice(cells.get(1).text());
                BigDecimal buyback = retailerPrice(cells.get(2).text());
                if (sell == null) continue;
                require(buyback == null || buyback.compareTo(sell) <= 0);
                prices.add(new Denomination(weight(cells.get(0).text() + " gr"), sell, null, buyback));
            }
            // Toko tidak selalu menjual semua pecahan, tetapi pecahan 1 gram wajib ada sebagai acuan.
            var weights = new HashSet<BigDecimal>();
            for (var price : prices) require(weights.add(price.weightGrams()));
            require(ANTAM_WEIGHTS.containsAll(weights) && weights.contains(BigDecimal.ONE));
            return new OfficialGoldQuote(OfficialGoldBrand.ANTAM_GALERI24, "IDR", null,
                    OfficialGoldBrand.ANTAM_GALERI24.priceType(), "Galeri 24 (Pegadaian)",
                    List.of(OfficialGoldPageClient.GALERI24), null, "Emas batangan Antam", date, date, null,
                    "Sesuai harga jual Galeri 24; rincian pajak tidak dicantumkan pada tabel.",
                    null, List.copyOf(prices));
        } catch (RuntimeException ex) {
            throw invalid("Antam di Galeri 24", ex);
        }
    }

    /** Galeri 24 menulis Rp0 untuk pecahan yang sedang tidak dijual atau tidak dibeli kembali. */
    private static BigDecimal retailerPrice(String text) {
        return text.strip().equals("Rp0") ? null : rupiah(text);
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
            LocalDate date = ubsDate(dateLabel.nextElementSibling().text());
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
            throw invalid("UBS", ex);
        }
    }

    public JewelryBuybackQuote jakartaSignature(Document doc) {
        try {
            Element heading = doc.select("span").stream()
                    .filter(span -> span.ownText().equalsIgnoreCase("Daftar Harga Buyback Hari Ini"))
                    .findFirst().orElseThrow();
            Element title = heading.parent();
            var updated = title.children().eachText().stream().map(JEWELRY_UPDATED::matcher)
                    .filter(java.util.regex.Matcher::matches).findFirst().orElseThrow();
            LocalDate date = LocalDate.parse(updated.group(1).strip(), INDONESIAN_DATE);
            Element table = title.nextElementSibling();
            require(table != null);
            var headers = table.getAllElements().stream()
                    .filter(e -> e.children().eachText().equals(List.of("KARAT", "HARGA/GRAM")))
                    .toList();
            var prices = new LinkedHashMap<String, JewelryBuybackQuote.Price>();
            for (Element header : headers) {
                Element rows = header.nextElementSibling();
                require(rows != null && rows.childrenSize() > 0);
                for (Element row : rows.children()) {
                    var cells = row.children();
                    require(cells.size() == 2 && cells.get(1).text().startsWith("Rp"));
                    Element label = cells.get(0);
                    // Penerbit memuat label yang sama untuk layar kecil dan besar di sel pertama.
                    Element firstLabel = label.firstElementChild();
                    var karat = JEWELRY_KARAT.matcher(firstLabel == null ? label.text() : firstLabel.text());
                    require(karat.matches());
                    String category = karat.group(1).toUpperCase(Locale.ROOT);
                    var price = new JewelryBuybackQuote.Price(category, rupiah(cells.get(1).text()));
                    var previous = prices.putIfAbsent(category, price);
                    require(previous == null || previous.equals(price));
                }
            }
            require(prices.containsKey("18K") && prices.containsKey("22K"));
            return new JewelryBuybackQuote("Jakarta Signature", OfficialGoldPageClient.JAKARTA_SIGNATURE,
                    "IDR", date, List.copyOf(prices.values()));
        } catch (RuntimeException ex) {
            throw invalid("Jakarta Signature", ex);
        }
    }

    private static LocalDate ubsDate(String text) {
        DateTimeParseException failure = null;
        for (DateTimeFormatter formatter : UBS_DATES) {
            try {
                return LocalDate.parse(text.strip(), formatter);
            } catch (DateTimeParseException ex) {
                failure = ex;
            }
        }
        throw failure;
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

    private static GoldPriceUnavailableException invalid(String brand, RuntimeException cause) {
        return new GoldPriceUnavailableException("Format harga " + brand + " tidak dapat diverifikasi.", cause);
    }
}

package id.aurumkala.service.goldprice;

import java.io.IOException;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.springframework.stereotype.Component;

@Component
public class OfficialGoldPageClient {
    public static final String ANTAM_SELL = "https://www.logammulia.com/id/harga-emas-hari-ini";
    public static final String ANTAM_BUYBACK = "https://www.logammulia.com/id/sell/gold";
    public static final String GALERI24 = "https://galeri24.co.id/harga-emas";
    public static final String UBS = "https://ubslifestyle.com/harga-buyback-hari-ini/";
    public static final String JAKARTA_SIGNATURE = "https://www.jakartasignature.com/id/daily-buyback-price";

    public Document get(String url) {
        if (!java.util.Set.of(ANTAM_SELL, ANTAM_BUYBACK, GALERI24, UBS, JAKARTA_SIGNATURE).contains(url)) {
            throw new IllegalArgumentException("Sumber harga tidak diizinkan");
        }
        try {
            var response = Jsoup.connect(url).userAgent("Aurumkala/1.0")
                    .timeout(15_000).maxBodySize(2_000_000).followRedirects(false).execute();
            if (response.statusCode() != 200) {
                throw new GoldPriceUnavailableException("Halaman harga tidak tersedia.");
            }
            return response.parse();
        } catch (IOException ex) {
            throw new GoldPriceUnavailableException("Halaman harga tidak dapat diakses.", ex);
        }
    }
}

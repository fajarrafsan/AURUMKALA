package id.aurumkala.model.goldprice;

import java.util.Locale;

/** Satu nilai untuk satu sumber harga; riwayat tiap sumber tidak pernah dicampur. */
public enum OfficialGoldBrand {
    ANTAM("official", "Harga resmi ANTAM"),
    /** Harga jual dan buyback emas Antam di toko Galeri 24 (Pegadaian), bukan harga dari Antam. */
    ANTAM_GALERI24("retailer", "Harga Antam di Galeri 24"),
    UBS("official", "Harga resmi UBS");

    private final String priceType;
    private final String title;

    OfficialGoldBrand(String priceType, String title) {
        this.priceType = priceType;
        this.title = title;
    }

    public String priceType() {
        return priceType;
    }

    public String title() {
        return title;
    }

    public static OfficialGoldBrand parse(String input) {
        try {
            return valueOf(input.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException | NullPointerException ex) {
            throw new IllegalArgumentException("brand harus ANTAM, ANTAM_GALERI24, atau UBS.");
        }
    }
}

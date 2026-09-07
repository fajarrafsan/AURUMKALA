package id.aurumkala.service.goldprice;

/** A public-safe error without an upstream URL, response body, or credential. */
public class GoldPriceUnavailableException extends RuntimeException {
    public GoldPriceUnavailableException(String message) {
        super(message);
    }
}

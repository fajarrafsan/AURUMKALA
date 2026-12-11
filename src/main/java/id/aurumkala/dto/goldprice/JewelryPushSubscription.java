package id.aurumkala.dto.goldprice;

import java.util.List;

public record JewelryPushSubscription(String expoPushToken, List<Target> targets) {
    public record Target(String armId, String karat, long pricePerGram, long afterId, boolean completed) { }
}

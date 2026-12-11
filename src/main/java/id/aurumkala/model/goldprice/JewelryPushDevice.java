package id.aurumkala.model.goldprice;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "jewelry_push_device", indexes = @Index(name = "idx_jewelry_push_next_check", columnList = "next_check_at"))
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class JewelryPushDevice {
    @Id
    @Column(length = 64)
    private String id;

    @Column(nullable = false, unique = true, length = 160)
    private String expoToken;

    @Column(nullable = false)
    private boolean active;

    @Column(nullable = false, columnDefinition = "text")
    private String targetsJson;

    @Column(name = "next_check_at")
    private Instant nextCheckAt;

    public JewelryPushDevice(String id, String expoToken) {
        this.id = id;
        this.expoToken = expoToken;
        this.active = true;
        this.targetsJson = "[]";
    }

    public void update(String token, String targets, Instant nextCheck) {
        if (!expoToken.equals(token)) active = true;
        expoToken = token;
        targetsJson = targets;
        nextCheckAt = active ? nextCheck : null;
    }

    public void deactivate() {
        active = false;
        nextCheckAt = null;
    }
}

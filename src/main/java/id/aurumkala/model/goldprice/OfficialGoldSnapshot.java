package id.aurumkala.model.goldprice;

import java.time.Instant;
import jakarta.persistence.*;
import lombok.*;

@Entity
@Table(name = "official_gold_snapshot", indexes = @Index(name = "idx_official_gold_brand_fetched", columnList = "brand,fetched_at"))
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OfficialGoldSnapshot {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private OfficialGoldBrand brand;

    @Column(name = "fetched_at", nullable = false)
    private Instant fetchedAt;

    @Column(nullable = false, columnDefinition = "text")
    private String quoteJson;
}

package id.aurumkala.model.goldprice;

import java.time.Instant;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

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

    // Teks biasa, bukan enum database, agar sumber baru tidak memerlukan perubahan kolom.
    @Enumerated(EnumType.STRING)
    @JdbcTypeCode(SqlTypes.VARCHAR)
    @Column(nullable = false, columnDefinition = "varchar(32)")
    private OfficialGoldBrand brand;

    @Column(name = "fetched_at", nullable = false)
    private Instant fetchedAt;

    @Column(nullable = false, columnDefinition = "text")
    private String quoteJson;
}

package id.aurumkala.repository.goldprice;

import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.model.goldprice.OfficialGoldSnapshot;

public interface OfficialGoldSnapshotRepository extends JpaRepository<OfficialGoldSnapshot, Long> {
    Optional<OfficialGoldSnapshot> findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand brand);
    Page<OfficialGoldSnapshot> findByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand brand, Pageable pageable);
}

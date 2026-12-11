package id.aurumkala.repository.goldprice;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import id.aurumkala.model.goldprice.JewelryBuybackSnapshot;

public interface JewelryBuybackSnapshotRepository extends JpaRepository<JewelryBuybackSnapshot, Long> {
    Optional<JewelryBuybackSnapshot> findFirstByOrderByIdDesc();
    List<JewelryBuybackSnapshot> findByIdGreaterThanOrderByIdAsc(long afterId, Pageable page);
}

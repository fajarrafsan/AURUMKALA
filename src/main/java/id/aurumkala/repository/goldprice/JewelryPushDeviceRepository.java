package id.aurumkala.repository.goldprice;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import id.aurumkala.model.goldprice.JewelryPushDevice;
import jakarta.persistence.LockModeType;

public interface JewelryPushDeviceRepository extends JpaRepository<JewelryPushDevice, String> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select device from JewelryPushDevice device where device.id = :id")
    Optional<JewelryPushDevice> lockById(@Param("id") String id);

    @Query("select device.id from JewelryPushDevice device where device.nextCheckAt <= :now order by device.nextCheckAt")
    List<String> findDueIds(@Param("now") Instant now, Pageable page);
}

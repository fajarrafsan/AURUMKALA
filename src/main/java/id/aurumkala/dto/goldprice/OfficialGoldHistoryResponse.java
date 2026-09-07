package id.aurumkala.dto.goldprice;

import java.util.List;
import org.springframework.data.domain.Page;

/** Stable public pagination contract, independent of Spring's Page implementation. */
public record OfficialGoldHistoryResponse(List<OfficialGoldResponse> content, int page, int size,
        int totalPages, long totalElements) {
    public static OfficialGoldHistoryResponse from(Page<OfficialGoldResponse> result) {
        return new OfficialGoldHistoryResponse(result.getContent(), result.getNumber(), result.getSize(),
                result.getTotalPages(), result.getTotalElements());
    }
}

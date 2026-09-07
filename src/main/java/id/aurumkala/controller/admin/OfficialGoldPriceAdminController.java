package id.aurumkala.controller.admin;

import java.util.Locale;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import id.aurumkala.dto.ApiResponse;
import id.aurumkala.dto.goldprice.OfficialGoldResponse;
import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.service.goldprice.GoldPriceUnavailableException;
import id.aurumkala.service.goldprice.OfficialGoldPriceService;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/admin/api/gold-price")
@RequiredArgsConstructor
@Tag(name = "Admin harga resmi Antam/UBS")
public class OfficialGoldPriceAdminController {
    private final OfficialGoldPriceService service;

    @Operation(summary = "Sinkronkan ulang harga resmi untuk satu merek")
    @PostMapping("/refresh")
    public ApiResponse<OfficialGoldResponse> refresh(
            @RequestParam(defaultValue = "ANTAM") String brand,
            @RequestHeader(value = "X-Requested-With", defaultValue = "") String requestedWith) {
        if (!"XMLHttpRequest".equals(requestedWith)) {
            throw new IllegalArgumentException("Permintaan sinkronisasi harus berasal dari dashboard admin.");
        }
        OfficialGoldBrand requestedBrand = brand(brand);
        OfficialGoldResponse result = service.refresh(requestedBrand);
        String message = result.fallback()
                ? "Sumber resmi tidak tersedia; data terakhir tetap digunakan"
                : "Harga resmi " + requestedBrand + " berhasil disinkronkan";
        return ApiResponse.success(message, result);
    }

    private OfficialGoldBrand brand(String input) {
        try {
            return OfficialGoldBrand.valueOf(input.strip().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException | NullPointerException ex) {
            throw new IllegalArgumentException("brand harus ANTAM atau UBS.");
        }
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiResponse<Void>> invalid(IllegalArgumentException ex) {
        return ResponseEntity.badRequest().body(ApiResponse.error(ex.getMessage()));
    }

    @ExceptionHandler(GoldPriceUnavailableException.class)
    public ResponseEntity<ApiResponse<Void>> unavailable(GoldPriceUnavailableException ex) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(ApiResponse.error(ex.getMessage()));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> unexpected(Exception ex) {
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResponse.error("Gagal menyinkronkan data harga resmi."));
    }
}

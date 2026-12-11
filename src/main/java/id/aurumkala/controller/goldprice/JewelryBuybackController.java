package id.aurumkala.controller.goldprice;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import id.aurumkala.dto.ApiResponse;
import id.aurumkala.dto.goldprice.JewelryBuybackPublications;
import id.aurumkala.dto.goldprice.JewelryBuybackResponse;
import id.aurumkala.service.goldprice.GoldPriceUnavailableException;
import id.aurumkala.service.goldprice.JewelryBuybackService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/gold-price/jewelry/buyback")
@RequiredArgsConstructor
@Tag(name = "Buyback emas perhiasan")
public class JewelryBuybackController {
    private final JewelryBuybackService service;

    @Operation(summary = "Harga buyback Jakarta Signature per karat",
            description = "Rupiah per gram sesuai publikasi sumber, termasuk tanggal publikasi.")
    @GetMapping("/latest")
    public ApiResponse<JewelryBuybackResponse> latest() {
        var result = service.latest();
        return ApiResponse.success(result.fallback() ? result.warning() : "Harga buyback perhiasan tersedia", result);
    }

    @Operation(summary = "Publikasi buyback yang sudah dicatat setelah ID tertentu")
    @GetMapping("/publications")
    public ApiResponse<JewelryBuybackPublications> publications(@RequestParam(defaultValue = "0") long afterId) {
        return ApiResponse.success("Publikasi buyback perhiasan tersedia", service.publications(afterId));
    }

    @ExceptionHandler({IllegalArgumentException.class, MethodArgumentTypeMismatchException.class})
    public ResponseEntity<ApiResponse<Void>> invalidCursor() {
        return ResponseEntity.badRequest().body(ApiResponse.error("afterId harus berupa bilangan bulat nonnegatif."));
    }

    @ExceptionHandler(GoldPriceUnavailableException.class)
    public ResponseEntity<ApiResponse<Void>> unavailable(GoldPriceUnavailableException ex) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(ApiResponse.error(ex.getMessage()));
    }
}

package id.aurumkala.controller.goldprice;

import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import id.aurumkala.dto.ApiResponse;
import id.aurumkala.dto.goldprice.OfficialGoldResponse;
import id.aurumkala.dto.goldprice.OfficialGoldHistoryResponse;
import id.aurumkala.model.goldprice.OfficialGoldBrand;
import id.aurumkala.service.goldprice.GoldPriceUnavailableException;
import id.aurumkala.service.goldprice.OfficialGoldPriceService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/gold-price")
@RequiredArgsConstructor
@Tag(name = "Harga resmi Antam/UBS")
public class OfficialGoldPriceController {
    private final OfficialGoldPriceService service;

    @GetMapping({"", "/"})
    public ApiResponse<?> endpoints() {
        return ApiResponse.success("AURUMKALA Official Monitor API", Map.of(
                "latest", "/gold-price/latest?brand=ANTAM",
                "antamGaleri24", "/gold-price/latest?brand=ANTAM_GALERI24",
                "ubs", "/gold-price/latest?brand=UBS",
                "jewelryBuyback", "/gold-price/jewelry/buyback/latest",
                "jewelryPublications", "/gold-price/jewelry/buyback/publications?afterId=0",
                "history", "/gold-price/history?brand=ANTAM&page=0&size=10",
                "dashboard", "/admin/harga-emas",
                "priceType", "official",
                "note", "Harga per pecahan sesuai publikasi sumber. ANTAM_GALERI24 adalah harga toko Galeri 24, bukan harga dari Antam. Riwayat dimulai sejak data pertama dikumpulkan."));
    }

    @Operation(summary = "Harga resmi terbaru per merek", description = "Publikasi Antam/UBS, atau harga Antam di Galeri 24 (ANTAM_GALERI24), dengan cache 15 menit; tanpa konversi kadar atau markup.")
    @GetMapping({"/latest", "/fetch-external"})
    public ApiResponse<OfficialGoldResponse> latest(@RequestParam(defaultValue = "ANTAM") String brand) {
        var requestedBrand = OfficialGoldBrand.parse(brand);
        var result = service.latest(requestedBrand);
        return ApiResponse.success(result.fallback()
                ? "Sumber resmi tidak tersedia; menampilkan salinan terakhir"
                : requestedBrand.title() + " berhasil diambil", result);
    }

    @Operation(summary = "Riwayat harga resmi yang sudah dikumpulkan")
    @GetMapping("/history")
    public ApiResponse<OfficialGoldHistoryResponse> history(@RequestParam(defaultValue = "ANTAM") String brand,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.success("Riwayat harga resmi",
                OfficialGoldHistoryResponse.from(service.history(OfficialGoldBrand.parse(brand), page, size)));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiResponse<Void>> invalid(IllegalArgumentException ex) {
        return ResponseEntity.badRequest().body(ApiResponse.error(ex.getMessage()));
    }

    @ExceptionHandler(GoldPriceUnavailableException.class)
    public ResponseEntity<ApiResponse<Void>> unavailable(GoldPriceUnavailableException ex) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(ApiResponse.error(ex.getMessage()));
    }

    @ExceptionHandler(org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiResponse<Void>> invalidNumber(Exception ex) {
        return ResponseEntity.badRequest().body(ApiResponse.error("page dan size harus berupa bilangan bulat."));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> unexpected(Exception ex) {
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResponse.error("Gagal menyiapkan data harga resmi."));
    }
}

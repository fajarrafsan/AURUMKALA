package id.aurumkala.controller.goldprice;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Locale;
import java.util.regex.Pattern;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import id.aurumkala.dto.ApiResponse;
import id.aurumkala.dto.goldprice.JewelryPushSubscription;
import id.aurumkala.service.goldprice.JewelryPushService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping(JewelryPushController.PATH)
@RequiredArgsConstructor
public class JewelryPushController {
    public static final String PATH = "/gold-price/jewelry/buyback/push/subscription";
    private static final Pattern UUID = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern EXPO_TOKEN = Pattern.compile("Expo(?:nent)?PushToken\\[[A-Za-z0-9_-]{18,120}]");
    private static final Pattern KARAT = Pattern.compile("(?:[1-9]|1[0-9]|2[0-4])K\\+?");
    private static final long MAX_SAFE_AMOUNT = 9_007_199_254_740_991L;

    private final JewelryPushService service;

    @Operation(summary = "Daftarkan perangkat dan target untuk push notifikasi buyback")
    @PutMapping
    public ApiResponse<Registration> register(
            @RequestHeader(name = HttpHeaders.AUTHORIZATION, required = false) String authorization,
            @RequestBody JewelryPushSubscription subscription) {
        String deviceId = deviceId(authorization);
        validate(subscription);
        boolean active = service.register(deviceId, subscription);
        return ApiResponse.success(active ? "Push notifikasi terdaftar." : "Token push perlu diperbarui.", new Registration(active));
    }

    @Operation(summary = "Hentikan push notifikasi untuk instalasi aplikasi ini")
    @DeleteMapping
    public ApiResponse<Registration> unregister(
            @RequestHeader(name = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        service.unregister(deviceId(authorization));
        return ApiResponse.success("Pendaftaran push dihapus.", new Registration(false));
    }

    private static String deviceId(String authorization) {
        String prefix = "Bearer ";
        if (authorization == null || !authorization.regionMatches(true, 0, prefix, 0, prefix.length())
                || !UUID.matcher(authorization.substring(prefix.length())).matches()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Identitas instalasi aplikasi diperlukan.");
        }
        String key = authorization.substring(prefix.length()).toLowerCase(Locale.ROOT);
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 tidak tersedia.", ex);
        }
    }

    private static void validate(JewelryPushSubscription subscription) {
        if (subscription.expoPushToken() == null || !EXPO_TOKEN.matcher(subscription.expoPushToken()).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Token push Expo tidak valid.");
        }
        if (subscription.targets() == null || subscription.targets().size() > 32) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Daftar target menerima maksimal 32 kadar.");
        }
        var karats = new HashSet<String>();
        var armIds = new HashSet<String>();
        for (var target : subscription.targets()) {
            if (target == null || target.karat() == null || !KARAT.matcher(target.karat()).matches()
                    || target.armId() == null || !UUID.matcher(target.armId()).matches()
                    || target.afterId() <= 0 || target.afterId() > MAX_SAFE_AMOUNT
                    || target.pricePerGram() <= 0 || target.pricePerGram() > MAX_SAFE_AMOUNT) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Data kadar, publikasi, atau harga target tidak valid.");
            }
            if (!karats.add(target.karat()) || !armIds.add(target.armId().toLowerCase(Locale.ROOT))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Setiap target harus memiliki kadar dan ID yang berbeda.");
            }
        }
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<ApiResponse<Void>> invalid(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(ApiResponse.error(ex.getReason()));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ApiResponse<Void>> invalidJson() {
        return ResponseEntity.badRequest().body(ApiResponse.error("Data pendaftaran push belum dapat dibaca."));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<ApiResponse<Void>> duplicateToken() {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(ApiResponse.error("Token perangkat sudah terdaftar. Coba lagi."));
    }

    @ExceptionHandler(PessimisticLockingFailureException.class)
    ResponseEntity<ApiResponse<Void>> deviceBusy() {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(ApiResponse.error("Pemberitahuan untuk perangkat ini sedang dikirim. Coba lagi sebentar."));
    }

    public record Registration(boolean registered) { }
}

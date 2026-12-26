package id.aurumkala.security;

import java.io.IOException;

import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import id.aurumkala.controller.goldprice.JewelryPushController;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * Pendaftaran push dapat dipanggil tanpa login dan isinya dibaca utuh ke memori sebelum diperiksa,
 * jadi ukurannya dibatasi lebih dulu. Daftar terpanjang (32 target) sekitar 5 KB.
 */
@Component
public class PushRequestSizeFilter extends OncePerRequestFilter {
    static final int MAX_BODY_BYTES = 16 * 1024;

    private final RequestMatcher registration = PathPatternRequestMatcher.withDefaults()
            .matcher(HttpMethod.PUT, JewelryPushController.PATH);

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !registration.matches(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long length = request.getContentLengthLong();
        if (length < 0) {
            reject(response, HttpStatus.LENGTH_REQUIRED, "Ukuran data pendaftaran push harus disertakan.");
        } else if (length > MAX_BODY_BYTES) {
            reject(response, HttpStatus.PAYLOAD_TOO_LARGE, "Data pendaftaran push terlalu besar.");
        } else {
            chain.doFilter(request, response);
        }
    }

    private static void reject(HttpServletResponse response, HttpStatus status, String message) throws IOException {
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write("{\"success\":false,\"message\":\"" + message + "\"}");
    }
}

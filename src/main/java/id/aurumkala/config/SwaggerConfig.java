package id.aurumkala.config;

import org.springdoc.core.models.GroupedOpenApi;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;

@Configuration
public class SwaggerConfig {

    @Bean
    OpenAPI officialGoldOpenAPI() {
        return new OpenAPI().info(new Info()
                .title("AURUMKALA API")
                .version("1.0.0")
                .description("API harga dan riwayat emas Antam, Antam di Galeri 24, serta UBS."));
    }

    @Bean
    GroupedOpenApi officialGoldEndpoints() {
        return GroupedOpenApi.builder()
                .group("harga-emas-resmi")
                .pathsToMatch("/gold-price/**", "/admin/api/gold-price/**")
                .build();
    }
}

package id.aurumkala.service.goldprice;

import static org.assertj.core.api.Assertions.*;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.context.ContextConfiguration;
import com.fasterxml.jackson.databind.ObjectMapper;
import id.aurumkala.model.goldprice.*;
import id.aurumkala.repository.goldprice.OfficialGoldSnapshotRepository;
import id.aurumkala.dto.goldprice.OfficialGoldQuote;

@DataJpaTest(properties = {
    "spring.jpa.hibernate.ddl-auto=create-drop",
    "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect"
})
@ContextConfiguration(classes = OfficialGoldRepositoryTest.DatabaseConfig.class)
class OfficialGoldRepositoryTest {
    @Configuration
    @EntityScan(basePackageClasses = OfficialGoldSnapshot.class)
    @EnableJpaRepositories(basePackageClasses = OfficialGoldSnapshotRepository.class)
    static class DatabaseConfig { }

    @Autowired
    OfficialGoldSnapshotRepository repository;

    @Test
    void exactPricesAndPublicationDatesSurviveStorageWithBrandIsolatedHistory() throws Exception {
        var mapper = new ObjectMapper().findAndRegisterModules();
        var parser = new OfficialGoldParser();
        var ubs = parser.ubs(OfficialGoldParserTest.fixture("ubs"));
        var antam = parser.antam(OfficialGoldParserTest.fixture("antam-sell"), OfficialGoldParserTest.fixture("antam-buyback"));
        Instant fetchedAt = Instant.parse("2026-09-05T12:00:00Z");
        repository.saveAndFlush(OfficialGoldSnapshot.builder().brand(OfficialGoldBrand.UBS).fetchedAt(fetchedAt)
                .quoteJson(mapper.writeValueAsString(ubs)).build());
        repository.saveAndFlush(OfficialGoldSnapshot.builder().brand(OfficialGoldBrand.ANTAM).fetchedAt(fetchedAt)
                .quoteJson(mapper.writeValueAsString(antam)).build());

        var result = repository.findFirstByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.UBS).orElseThrow();
        assertThat(mapper.readValue(result.getQuoteJson(), OfficialGoldQuote.class)).isEqualTo(ubs);
        var history = repository.findByBrandOrderByFetchedAtDescIdDesc(OfficialGoldBrand.ANTAM, PageRequest.of(0, 1));
        assertThat(history.getTotalElements()).isEqualTo(1);
        assertThat(history.getContent().get(0).getBrand()).isEqualTo(OfficialGoldBrand.ANTAM);
        assertThat(mapper.readValue(history.getContent().get(0).getQuoteJson(), OfficialGoldQuote.class)).isEqualTo(antam);
    }
}

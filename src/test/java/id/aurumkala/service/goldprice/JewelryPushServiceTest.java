package id.aurumkala.service.goldprice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;

import com.fasterxml.jackson.databind.ObjectMapper;

import id.aurumkala.dto.goldprice.JewelryBuybackPublications;
import id.aurumkala.dto.goldprice.JewelryBuybackPublications.Publication;
import id.aurumkala.dto.goldprice.JewelryBuybackQuote.Price;
import id.aurumkala.dto.goldprice.JewelryPushSubscription;
import id.aurumkala.repository.goldprice.JewelryPushDeviceRepository;

@DataJpaTest(properties = "spring.jpa.hibernate.ddl-auto=create-drop")
@ContextConfiguration(classes = OfficialGoldRepositoryTest.DatabaseConfig.class)
class JewelryPushServiceTest {
    private static final String DEVICE = "test-installation";
    private static final String TOKEN = "ExpoPushToken[simulation_test_facebook_123]";
    private static final String ARM = "11657b4a-51e3-4c18-8ab6-23fdf7e2cda3";

    @Autowired private JewelryPushDeviceRepository devices;
    @Autowired private PlatformTransactionManager transactionManager;

    private final JewelryBuybackService buyback = mock(JewelryBuybackService.class);
    private final ExpoPushClient expo = mock(ExpoPushClient.class);
    private final AtomicReference<Instant> now = new AtomicReference<>(Instant.parse("2026-12-11T02:00:00Z"));

    @Test
    void waitsForNextPublicationAndKeepsOneTicketAcrossAppResync() {
        var service = service();
        assertThat(service.register(DEVICE, subscription(false))).isTrue();
        when(buyback.publications(10)).thenReturn(new JewelryBuybackPublications(List.of(), false));
        service.checkRegisteredDevices();
        verifyNoInteractions(expo);

        when(buyback.publications(10)).thenReturn(new JewelryBuybackPublications(
                List.of(publication(11, 1_950_000), publication(12, 2_000_000), publication(13, 1_900_000)), false));
        when(expo.send(anyList())).thenReturn(List.of(new ExpoPushClient.Result(true, "ticket-1", "")));
        now.updateAndGet(time -> time.plusSeconds(21));
        service.checkRegisteredDevices(); // The app makes no calls while the publication changes.

        ArgumentCaptor<List<ExpoPushClient.Message>> messages = ArgumentCaptor.captor();
        verify(expo).send(messages.capture());
        assertThat(messages.getValue()).singleElement().satisfies(message -> {
            assertThat(message.to()).isEqualTo(TOKEN);
            assertThat(message.body()).contains("Rp2.000.000", "publikasi 11 Des 2026");
            assertThat(message.channelId()).isEqualTo(ExpoPushClient.CHANNEL_ID);
            assertThat(message.data()).containsEntry("publicationId", "12");
        });

        assertThat(service.register(DEVICE, subscription(true))).isTrue();
        service.checkRegisteredDevices();
        when(expo.receipts(List.of("ticket-1"))).thenReturn(Map.of(),
                Map.of("ticket-1", new ExpoPushClient.Result(true, "", "")));
        now.updateAndGet(time -> time.plusSeconds(900));
        service.checkRegisteredDevices();
        now.updateAndGet(time -> time.plusSeconds(300));
        service.checkRegisteredDevices();
        verify(expo, times(1)).send(anyList());
        verify(expo, times(2)).receipts(List.of("ticket-1"));
        assertThat(devices.findById(DEVICE).orElseThrow().getNextCheckAt()).isNull();
    }

    @Test
    void retriesTemporaryFailuresAndStopsUsingAnUnregisteredToken() {
        var service = service();
        service.register(DEVICE, subscription(false));
        when(buyback.publications(10)).thenReturn(new JewelryBuybackPublications(List.of(publication(11, 2_001_000)), false));
        when(expo.send(anyList())).thenThrow(new ExpoPushClient.PushException(true))
                .thenReturn(List.of(new ExpoPushClient.Result(false, "", "DeviceNotRegistered")));

        service.checkRegisteredDevices();
        service.checkRegisteredDevices();
        verify(expo).send(anyList());
        now.updateAndGet(time -> time.plusSeconds(30));
        service.checkRegisteredDevices();
        assertThat(service.register(DEVICE, subscription(false))).isFalse();
        assertThat(devices.findById(DEVICE).orElseThrow().getNextCheckAt()).isNull();
        now.updateAndGet(time -> time.plusSeconds(90));
        service.checkRegisteredDevices();
        verify(expo, times(2)).send(anyList());
        service.unregister(DEVICE);
        assertThat(devices.findById(DEVICE)).isEmpty();
    }

    @Test
    void checksEveryDueDeviceInOneRunEvenWhenSomeOfThemFail() {
        var service = service();
        for (int index = 0; index < 45; index++) {
            service.register("device-" + index, subscription("ExpoPushToken[simulation_device_token_" + index + "]", false));
        }
        for (int index = 0; index < 25; index++) {
            devices.findById("device-" + index).orElseThrow().update("ExpoPushToken[broken_" + index + "]", "rusak", now.get().minusSeconds(60));
        }
        devices.flush();
        when(buyback.publications(10)).thenReturn(new JewelryBuybackPublications(List.of(), false));

        service.checkRegisteredDevices();

        assertThat(devices.findDueIds(now.get(), org.springframework.data.domain.PageRequest.of(0, 100)))
                .hasSize(25).allMatch(id -> Integer.parseInt(id.substring(7)) < 25);
    }

    @Test
    void aNewInstallationReplacesTheOldRegistrationOfTheSamePhone() {
        var service = service();
        service.register("old-installation", subscription(false));
        assertThat(service.register(DEVICE, subscription(false))).isTrue();
        assertThat(devices.existsById(DEVICE)).isTrue();
        assertThat(devices.findDueIds(now.get(), org.springframework.data.domain.PageRequest.of(0, 10))).containsExactly(DEVICE);
    }

    private JewelryPushService service() {
        Clock clock = mock(Clock.class);
        when(clock.instant()).thenAnswer(invocation -> now.get());
        return new JewelryPushService(devices, buyback, expo, new ObjectMapper().findAndRegisterModules(), transactionManager, true, clock);
    }

    private static JewelryPushSubscription subscription(boolean completed) {
        return subscription(TOKEN, completed);
    }

    private static JewelryPushSubscription subscription(String token, boolean completed) {
        return new JewelryPushSubscription(token, List.of(new JewelryPushSubscription.Target(ARM, "22K", 2_000_000, 10, completed)));
    }

    private static Publication publication(long id, long price) {
        return new Publication(id, LocalDate.of(2026, 12, 11), List.of(new Price("22K", BigDecimal.valueOf(price))));
    }
}

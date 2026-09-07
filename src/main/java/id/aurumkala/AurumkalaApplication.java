package id.aurumkala;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class AurumkalaApplication {

	public static void main(String[] args) {
		SpringApplication.run(AurumkalaApplication.class, args);
	}
}

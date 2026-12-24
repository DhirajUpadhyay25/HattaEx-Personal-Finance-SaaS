package com.moneydesk;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

// Entry point for the HattaEx Spring Boot application.
// @SpringBootApplication enables auto-configuration, component scanning
// under com.moneydesk, and configuration properties support.
@SpringBootApplication
public class MoneyDeskApplication {

    public static void main(String[] args) {
        // Starts the embedded Tomcat server, loads application.yml,
        // runs Flyway migrations, and wires all controllers/services.
        SpringApplication.run(MoneyDeskApplication.class, args);
    }
}

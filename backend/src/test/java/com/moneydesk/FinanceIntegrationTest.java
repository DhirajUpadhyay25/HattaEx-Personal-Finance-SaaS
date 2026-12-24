package com.moneydesk;

import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

// Full Spring Boot integration tests.
// By default runs against an in-memory H2 database in PostgreSQL compatibility mode;
// CI can override TEST_DB_* env vars to run the exact same tests against real PostgreSQL.
@SpringBootTest(properties = {
        "spring.datasource.url=${TEST_DB_URL:jdbc:h2:mem:moneydesk;MODE=PostgreSQL;DB_CLOSE_DELAY=-1}",
        "spring.datasource.username=${TEST_DB_USER:sa}",
        "spring.datasource.password=${TEST_DB_PASSWORD:}",
        "spring.datasource.driver-class-name=${TEST_DB_DRIVER:org.h2.Driver}",
        "spring.session.jdbc.initialize-schema=never",
        "server.servlet.session.cookie.secure=false"
})
@AutoConfigureMockMvc
class FinanceIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcClient db;

    @Autowired
    PasswordEncoder encoder;

    private static final String EXPENSE =
            "{\"name\":\"Lunch\",\"amount\":125.50,\"category\":\"Food & dining\",\"expenseDate\":\"2026-12-20\",\"method\":\"UPI\"}";

    // Helper that inserts a throwaway user account directly into the database and returns its email.
    private String account() {
        String email = UUID.randomUUID() + "@example.test";
        db.sql("INSERT INTO accounts(id,email,name,password_hash) VALUES(:id,:email,:name,:hash)")
                .param("id", UUID.randomUUID())
                .param("email", email)
                .param("name", "Test")
                .param("hash", encoder.encode("strong-password-123"))
                .update();
        return email;
    }

    // Verifies protected routes reject unauthenticated calls, mutations require CSRF, and CSRF token endpoint works.
    @Test
    void anonymousAndCsrf() throws Exception {
        mvc.perform(get("/api/expenses")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/auth/csrf")).andExpect(status().isOk()).andExpect(jsonPath("$.token").isNotEmpty());
    }

    // Verifies registration stores a BCrypt hash (never plaintext) and login/logout work correctly.
    @Test
    void registrationStoresHashAndLoginLogoutWorks() throws Exception {
        String email = UUID.randomUUID() + "@example.test";
        mvc.perform(post("/api/auth/register")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Test User\",\"email\":\"" + email + "\",\"password\":\"secure-password-123\"}"))
                .andExpect(status().isCreated());

        String hash = db.sql("SELECT password_hash FROM accounts WHERE email=:email")
                .param("email", email)
                .query(String.class)
                .single();
        assertThat(hash).isNotEqualTo("secure-password-123");
        assertThat(encoder.matches("secure-password-123", hash)).isTrue();

        mvc.perform(post("/api/auth/login").with(csrf()).param("email", email).param("password", "secure-password-123"))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/auth/login").with(csrf()).param("email", email).param("password", "incorrect"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/logout").with(user(email)).with(csrf()))
                .andExpect(status().isNoContent());
    }

    // Verifies account B cannot read, edit, or delete account A's expenses, and negative amounts fail validation.
    @Test
    void accountsAreIsolatedAndInputsValidated() throws Exception {
        String a = account(), b = account();
        String out = mvc.perform(post("/api/expenses")
                        .with(user(a))
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(EXPENSE))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.amount").value(125.5))
                .andReturn()
                .getResponse()
                .getContentAsString();
        UUID id = UUID.fromString(new com.fasterxml.jackson.databind.ObjectMapper().readTree(out).get("id").asText());

        mvc.perform(get("/api/expenses").with(user(b)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(put("/api/expenses/" + id).with(user(b)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(EXPENSE))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/expenses/" + id).with(user(b)).with(csrf()))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/expenses").with(user(a)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(EXPENSE.replace("125.50", "-5")))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/expenses").with(user(a)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    // Verifies confirming a renewal creates one expense + one payment history row and rejects duplicates with 409.
    @Test
    void recurringPaymentAtomicAndDuplicateRejected() throws Exception {
        String a = account();
        String body = "{\"name\":\"Internet\",\"amount\":699.00,\"category\":\"Bills & utilities\",\"cycle\":\"MONTHLY\",\"nextPayment\":\"2026-01-31\",\"method\":\"UPI AutoPay\",\"autoPay\":true,\"active\":true}";
        String out = mvc.perform(post("/api/subscriptions")
                        .with(user(a))
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getContentAsString();
        String id = new com.fasterxml.jackson.databind.ObjectMapper().readTree(out).get("id").asText();

        String paid = "{\"scheduledDate\":\"2026-01-31\",\"paidDate\":\"2026-01-31\"}";
        mvc.perform(post("/api/subscriptions/" + id + "/paid").with(user(a)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(paid))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.nextPayment").value("2026-02-28"));
        mvc.perform(post("/api/subscriptions/" + id + "/paid").with(user(a)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(paid))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/expenses").with(user(a)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/payments").with(user(a)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    // Verifies a subscription anchored on the 31st snaps back to March 31 after February 28.
    @Test
    void endOfMonthAnchorRestored() {
        assertThat(FinanceService.nextDate(LocalDate.of(2026, 2, 28), Models.Cycle.MONTHLY, 31))
                .isEqualTo(LocalDate.of(2026, 3, 31));
    }
}

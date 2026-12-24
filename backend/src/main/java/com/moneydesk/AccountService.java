package com.moneydesk;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;

import static com.moneydesk.Models.*;

// Handles account-related database operations: registration, profile lookup, and budget updates.
@Service
public class AccountService {

    private final JdbcClient db;
    private final PasswordEncoder encoder;

    AccountService(JdbcClient db, PasswordEncoder encoder) {
        this.db = db;
        this.encoder = encoder;
    }

    // Registers a new account with a normalized lowercase email and BCrypt-hashed password.
    public void register(Register input) {
        // BCrypt ignores bytes past 72 UTF-8 bytes, so reject longer passwords explicitly.
        if (input.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at most 72 UTF-8 bytes");
        }

        try {
            db.sql("INSERT INTO accounts(id,name,email,password_hash) VALUES(:id,:name,:email,:password)")
                    .param("id", UUID.randomUUID())
                    .param("name", input.name().strip())
                    .param("email", input.email().strip().toLowerCase(Locale.ROOT))
                    .param("password", encoder.encode(input.password()))
                    .update();
        } catch (DuplicateKeyException ex) {
            // Email has a UNIQUE constraint in PostgreSQL, so duplicates fail cleanly with 409 Conflict.
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Account already exists");
        }
    }

    // Fetches the logged-in user's profile (id, name, email, budget).
    public Profile profile(String email) {
        return db.sql("SELECT id,name,email,budget FROM accounts WHERE email=:email")
                .param("email", email)
                .query(Profile.class)
                .optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    // Updates the account's monthly spending budget and returns the refreshed profile.
    public Profile budget(String email, BigDecimal budget) {
        db.sql("UPDATE accounts SET budget=:budget WHERE email=:email")
                .param("budget", budget)
                .param("email", email)
                .update();
        return profile(email);
    }
}

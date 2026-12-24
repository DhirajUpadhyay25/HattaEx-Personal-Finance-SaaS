package com.moneydesk;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.Map;

import static com.moneydesk.Models.*;

// REST controller for authentication helpers and the logged-in user's profile/budget.
// Login (POST /api/auth/login) and logout (POST /api/auth/logout) are handled by SecurityConfig.
@RestController
@RequestMapping("/api")
public class AuthController {

    private final AccountService accounts;

    AuthController(AccountService accounts) {
        this.accounts = accounts;
    }

    // Returns the active CSRF token and header name (X-CSRF-TOKEN).
    // Calling this also ensures a server-side session exists before mutations.
    @GetMapping("/auth/csrf")
    Map<String, String> csrf(CsrfToken token) {
        return Map.of("token", token.getToken(), "headerName", token.getHeaderName());
    }

    // Creates a new user account (201 Created, empty body).
    @PostMapping("/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    void register(@Valid @RequestBody Register input) {
        accounts.register(input);
    }

    // Returns the currently authenticated user's profile (Principal comes from the session).
    @GetMapping("/me")
    Profile me(Principal p) {
        return accounts.profile(p.getName());
    }

    // Updates the currently authenticated user's monthly budget.
    @PutMapping("/me/budget")
    Profile budget(Principal p, @Valid @RequestBody Budget input) {
        return accounts.budget(p.getName(), input.budget());
    }
}

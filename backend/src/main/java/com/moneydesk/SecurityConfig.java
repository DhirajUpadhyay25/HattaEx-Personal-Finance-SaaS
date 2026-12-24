package com.moneydesk;

import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy;

import java.util.Locale;

// Central Spring Security configuration: password hashing, DB user lookup,
// CSRF protection, form login/logout, response security headers, and auth throttling.
@Configuration
public class SecurityConfig {

    // Prevents Spring Boot from auto-registering AuthThrottle as a standalone servlet filter,
    // because we explicitly place it inside the Spring Security filter chain below.
    @Bean
    FilterRegistrationBean<AuthThrottle> throttleRegistration(AuthThrottle filter) {
        FilterRegistrationBean<AuthThrottle> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }

    // BCrypt with cost factor 12 hashes passwords safely before storing them in PostgreSQL.
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(12);
    }

    // Loads user credentials from the accounts table during login.
    // Emails are trimmed and lowercased so login is case-insensitive.
    @Bean
    UserDetailsService userDetailsService(JdbcClient db) {
        return email -> db.sql("SELECT email,password_hash FROM accounts WHERE email = :email")
                .param("email", email.strip().toLowerCase(Locale.ROOT))
                .query((rs, n) -> User.withUsername(rs.getString("email"))
                        .password(rs.getString("password_hash"))
                        .roles("USER")
                        .build())
                .optional()
                .orElseThrow(() -> new UsernameNotFoundException("Invalid credentials"));
    }

    // Defines endpoint access rules and HTTP security behavior for the whole app.
    @Bean
    SecurityFilterChain security(HttpSecurity http, AuthThrottle throttle) throws Exception {
        http
                // Static assets, health check, CSRF endpoint, register, and login are public;
                // every other API endpoint requires an authenticated session.
                .authorizeHttpRequests(a -> a
                        .requestMatchers(
                                "/",
                                "/index.html",
                                "/assets/**",
                                "/favicon.ico",
                                "/favicon.svg",
                                "/hattaex-icon.svg",
                                "/hattaex-logo-light.svg",
                                "/hattaex-logo-dark.svg",
                                "/actuator/health",
                                "/api/auth/csrf",
                                "/api/auth/register",
                                "/api/auth/login"
                        ).permitAll()
                        .anyRequest().authenticated()
                )
                // Stores the CSRF token in the server-side HTTP session (backed by SPRING_SESSION in PostgreSQL).
                .csrf(c -> c.csrfTokenRepository(new HttpSessionCsrfTokenRepository()))
                // Handles POST /api/auth/login as form-urlencoded (email + password) and returns status codes only.
                .formLogin(l -> l
                        .loginProcessingUrl("/api/auth/login")
                        .usernameParameter("email")
                        .successHandler((req, res, auth) -> res.setStatus(204))
                        .failureHandler((req, res, err) -> res.sendError(401, "Invalid credentials"))
                )
                // Handles POST /api/auth/logout by invalidating the session and clearing session cookies.
                .logout(l -> l
                        .logoutUrl("/api/auth/logout")
                        .invalidateHttpSession(true)
                        .clearAuthentication(true)
                        .deleteCookies("SESSION", "JSESSIONID")
                        .logoutSuccessHandler((req, res, auth) -> res.setStatus(204))
                )
                // Returns clean 401/403 JSON-friendly status errors instead of redirecting to an HTML login page.
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((req, res, err) -> res.sendError(401, "Authentication required"))
                        .accessDeniedHandler((req, res, err) -> res.sendError(403, "Access denied"))
                )
                // Not needed for a SPA/REST API (no server-side redirect-after-login flow).
                .requestCache(AbstractHttpConfigurer::disable)
                // Adds strict browser security headers (Content-Security-Policy and Referrer-Policy).
                .headers(h -> h
                        .contentSecurityPolicy(c -> c.policyDirectives(
                                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                                        + "img-src 'self' data:; object-src 'none'; base-uri 'self'; "
                                        + "frame-ancestors 'none'; form-action 'self'"
                        ))
                        .referrerPolicy(r -> r.policy(ReferrerPolicy.NO_REFERRER))
                )
                // Applies rate limiting before Spring Security checks username/password.
                .addFilterBefore(throttle, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }
}

package com.moneydesk;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.concurrent.ConcurrentHashMap;

/** Per-instance abuse mitigation; add distributed edge rate limiting for multi-instance deployment. */
@Component
public class AuthThrottle extends OncePerRequestFilter {

    // Tracks the start timestamp of the current 60-second window and how many requests arrived.
    private record Window(long start, int count) {
    }

    // In-memory request counter keyed by client IP address.
    private final ConcurrentHashMap<String, Window> attempts = new ConcurrentHashMap<>();

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String path = req.getServletPath();

        // Only rate-limit POST calls to login and registration.
        if ("POST".equals(req.getMethod())
                && (path.equals("/api/auth/login") || path.equals("/api/auth/register"))) {
            long now = System.currentTimeMillis();

            // Remove expired 60-second windows so memory stays bounded.
            attempts.entrySet().removeIf(x -> now - x.getValue().start() > 60000);

            // Hard cap the map size so a flood of random IPs cannot exhaust memory.
            if (attempts.size() >= 10000 && !attempts.containsKey(req.getRemoteAddr())) {
                res.sendError(429, "Try again later");
                return;
            }

            // Start a fresh window after 60 seconds, otherwise increment the existing counter.
            Window w = attempts.compute(req.getRemoteAddr(), (key, old) ->
                    old == null || now - old.start() > 60000
                            ? new Window(now, 1)
                            : new Window(old.start(), old.count() + 1));

            // Allow up to 12 auth attempts per IP per minute.
            if (w.count() > 12) {
                res.setHeader("Retry-After", "60");
                res.sendError(429, "Try again later");
                return;
            }
        }

        // Continue down the Spring Security filter chain.
        chain.doFilter(req, res);
    }
}

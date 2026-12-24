package com.moneydesk;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

// Global REST exception handler that turns common exceptions into clean JSON responses
// instead of leaking internal stack traces or database details.
@RestControllerAdvice
public class Errors {

    // Handles explicit HTTP errors thrown by services (400, 401, 404, 409, etc.).
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> status(ResponseStatusException e) {
        return ResponseEntity
                .status(e.getStatusCode())
                .body(Map.of("message", e.getReason() == null ? "Request failed" : e.getReason()));
    }

    // Handles @Valid DTO validation failures and returns the offending field messages.
    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<?> invalid(MethodArgumentNotValidException e) {
        return ResponseEntity
                .badRequest()
                .body(Map.of(
                        "message", "Check your input",
                        "fields", e.getBindingResult().getFieldErrors().stream()
                                .map(x -> x.getField() + ": " + x.getDefaultMessage())
                                .toList()
                ));
    }

    // Handles database constraint violations (for example duplicate unique keys) as 409 Conflict.
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> conflict() {
        return ResponseEntity
                .status(409)
                .body(Map.of("message", "Record conflicts with existing data"));
    }
}

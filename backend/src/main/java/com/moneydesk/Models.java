package com.moneydesk;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

// Holds all request/response DTOs (Java records) used by controllers and services.
// Keeping this class final with a private constructor prevents instantiation.
public final class Models {

    private Models() {
    }

    // Request payload for POST /api/auth/register.
    // Password length matches BCrypt's 72-byte limit (UTF-8 byte length is also checked in AccountService).
    public record Register(
            @NotBlank @Size(max = 100) String name,
            @NotBlank @Email @Size(max = 254) String email,
            @NotBlank @Size(min = 12, max = 72) String password
    ) {
    }

    // Response payload representing the logged-in user's account profile.
    // Password hash is intentionally excluded so it is never sent to the browser.
    public record Profile(
            UUID id,
            String name,
            String email,
            BigDecimal budget
    ) {
    }

    // Request payload for PUT /api/me/budget (0.00 means no budget limit set).
    public record Budget(
            @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal budget
    ) {
    }

    // Response payload for an expense row returned to the frontend.
    public record Expense(
            UUID id,
            String name,
            BigDecimal amount,
            String category,
            LocalDate expenseDate,
            String method
    ) {
    }

    // Request payload for creating or updating an expense.
    public record ExpenseInput(
            @NotBlank @Size(max = 120) String name,
            @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
            @NotBlank @Size(max = 40) String category,
            @NotNull LocalDate expenseDate,
            @NotBlank @Size(max = 30) String method
    ) {
    }

    // Supported recurring billing cycles for subscriptions.
    public enum Cycle {
        WEEKLY,
        MONTHLY,
        QUARTERLY,
        YEARLY
    }

    // Response payload for a subscription row.
    // anchorDay preserves the original day-of-month (e.g. 31) across shorter months like February.
    public record Subscription(
            UUID id,
            String name,
            BigDecimal amount,
            String category,
            Cycle cycle,
            LocalDate nextPayment,
            int anchorDay,
            String method,
            boolean autoPay,
            boolean active
    ) {
    }

    // Request payload for creating or updating a subscription.
    public record SubscriptionInput(
            @NotBlank @Size(max = 120) String name,
            @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
            @NotBlank @Size(max = 40) String category,
            @NotNull Cycle cycle,
            @NotNull LocalDate nextPayment,
            @NotBlank @Size(max = 30) String method,
            @NotNull Boolean autoPay,
            @NotNull Boolean active
    ) {
    }

    // Request payload for POST /api/subscriptions/{id}/paid.
    // scheduledDate must match the subscription's current nextPayment to prevent duplicate confirms.
    public record PaymentInput(
            @NotNull LocalDate scheduledDate,
            @NotNull LocalDate paidDate
    ) {
    }

    // Response payload for a confirmed subscription payment history record.
    public record Payment(
            UUID id,
            UUID subscriptionId,
            LocalDate scheduledDate,
            LocalDate paidDate,
            BigDecimal amount,
            UUID expenseId
    ) {
    }
}

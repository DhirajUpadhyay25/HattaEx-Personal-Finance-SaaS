package com.moneydesk;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.time.YearMonth;
import java.util.*;

import static com.moneydesk.Models.*;

// REST controller exposing CRUD endpoints for expenses, subscriptions, and payment history.
// All routes here require authentication (enforced by SecurityConfig).
@RestController
@RequestMapping("/api")
public class FinanceController {

    private final FinanceService finance;
    private final AccountService accounts;

    FinanceController(FinanceService f, AccountService a) {
        finance = f;
        accounts = a;
    }

    // Resolves the authenticated user's account UUID from the session Principal.
    private UUID owner(Principal p) {
        return accounts.profile(p.getName()).id();
    }

    // GET /api/expenses (optional ?month=YYYY-MM filter)
    @GetMapping("/expenses")
    List<Expense> expenses(Principal p, @RequestParam(required = false) YearMonth month) {
        return finance.expenses(owner(p), month);
    }

    // POST /api/expenses — creates a new expense (201 Created)
    @PostMapping("/expenses")
    @ResponseStatus(HttpStatus.CREATED)
    Expense add(Principal p, @Valid @RequestBody ExpenseInput e) {
        return finance.addExpense(owner(p), e);
    }

    // PUT /api/expenses/{id} — edits an existing expense owned by this user
    @PutMapping("/expenses/{id}")
    Expense edit(Principal p, @PathVariable UUID id, @Valid @RequestBody ExpenseInput e) {
        return finance.updateExpense(owner(p), id, e);
    }

    // DELETE /api/expenses/{id} — removes an expense owned by this user (204 No Content)
    @DeleteMapping("/expenses/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(Principal p, @PathVariable UUID id) {
        finance.deleteExpense(owner(p), id);
    }

    // GET /api/subscriptions — lists all subscriptions for this user
    @GetMapping("/subscriptions")
    List<Subscription> subs(Principal p) {
        return finance.subs(owner(p));
    }

    // POST /api/subscriptions — creates a recurring subscription (201 Created)
    @PostMapping("/subscriptions")
    @ResponseStatus(HttpStatus.CREATED)
    Subscription addSub(Principal p, @Valid @RequestBody SubscriptionInput s) {
        return finance.addSub(owner(p), s);
    }

    // PUT /api/subscriptions/{id} — updates or pauses/resumes a subscription
    @PutMapping("/subscriptions/{id}")
    Subscription editSub(Principal p, @PathVariable UUID id, @Valid @RequestBody SubscriptionInput s) {
        return finance.updateSub(owner(p), id, s);
    }

    // DELETE /api/subscriptions/{id} — deletes a subscription (204 No Content)
    @DeleteMapping("/subscriptions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteSub(Principal p, @PathVariable UUID id) {
        finance.deleteSub(owner(p), id);
    }

    // POST /api/subscriptions/{id}/paid — atomically logs payment, creates expense, and advances next date
    @PostMapping("/subscriptions/{id}/paid")
    Subscription paid(Principal p, @PathVariable UUID id, @Valid @RequestBody PaymentInput input) {
        return finance.markPaid(owner(p), id, input);
    }

    // GET /api/payments — lists payment history for confirmed subscription renewals
    @GetMapping("/payments")
    List<Payment> payments(Principal p) {
        return finance.payments(owner(p));
    }
}

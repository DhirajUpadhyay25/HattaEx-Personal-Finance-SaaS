package com.moneydesk;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.*;
import java.util.*;

import static com.moneydesk.Models.*;

// Business logic and SQL access for expenses, recurring subscriptions, and payment history.
// Every query filters by account_id so users can only read or modify their own data.
@Service
public class FinanceService {

    private final JdbcClient db;

    // Allowed categories and payment methods (kept in sync with the dropdown lists in frontend/src/main.jsx).
    private static final Set<String> CATEGORIES = Set.of(
            "Food & dining", "Transport", "Shopping", "Bills & utilities",
            "Education", "Health", "Entertainment", "Rent & housing", "Other"
    );

    private static final Set<String> METHODS = Set.of(
            "UPI", "Cash", "Credit card", "Debit card",
            "Bank transfer", "UPI AutoPay", "Bank mandate", "Other"
    );

    FinanceService(JdbcClient db) {
        this.db = db;
    }

    // Validates category, payment method, and reasonable date range beyond Bean Validation.
    private void validate(String category, String method, LocalDate date) {
        if (!CATEGORIES.contains(category)
                || !METHODS.contains(method)
                || date.getYear() < 2000
                || date.getYear() > 2100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid category, payment method or date");
        }
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Record not found");
    }

    // Throws 404 if an UPDATE/DELETE affected zero rows (missing ID or belongs to another account).
    private static void check(int count) {
        if (count == 0) {
            throw missing();
        }
    }

    // Lists all expenses for the account, or only those within the requested YYYY-MM month.
    public List<Expense> expenses(UUID owner, YearMonth month) {
        if (month == null) {
            return db.sql("SELECT id,name,amount,category,expense_date,method FROM expenses WHERE account_id=:owner ORDER BY expense_date DESC, id")
                    .param("owner", owner)
                    .query(Expense.class)
                    .list();
        }

        // Uses a half-open range [first day of month, first day of next month) so indexes work cleanly.
        return db.sql("SELECT id,name,amount,category,expense_date,method FROM expenses WHERE account_id=:owner AND expense_date>=:start AND expense_date<:end ORDER BY expense_date DESC,id")
                .param("owner", owner)
                .param("start", month.atDay(1))
                .param("end", month.plusMonths(1).atDay(1))
                .query(Expense.class)
                .list();
    }

    // Inserts a new expense owned by the authenticated account.
    public Expense addExpense(UUID owner, ExpenseInput input) {
        validate(input.category(), input.method(), input.expenseDate());
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO expenses(id,account_id,name,amount,category,expense_date,method) VALUES(:id,:owner,:name,:amount,:category,:date,:method)")
                .param("id", id)
                .param("owner", owner)
                .param("name", input.name().strip())
                .param("amount", input.amount())
                .param("category", input.category())
                .param("date", input.expenseDate())
                .param("method", input.method())
                .update();
        return new Expense(id, input.name().strip(), input.amount(), input.category(), input.expenseDate(), input.method());
    }

    // Updates an existing expense only if both id and account_id match.
    public Expense updateExpense(UUID owner, UUID id, ExpenseInput input) {
        validate(input.category(), input.method(), input.expenseDate());
        check(db.sql("UPDATE expenses SET name=:name,amount=:amount,category=:category,expense_date=:date,method=:method WHERE id=:id AND account_id=:owner")
                .param("id", id)
                .param("owner", owner)
                .param("name", input.name().strip())
                .param("amount", input.amount())
                .param("category", input.category())
                .param("date", input.expenseDate())
                .param("method", input.method())
                .update());
        return new Expense(id, input.name().strip(), input.amount(), input.category(), input.expenseDate(), input.method());
    }

    // Deletes an expense only if it belongs to the authenticated account.
    public void deleteExpense(UUID owner, UUID id) {
        check(db.sql("DELETE FROM expenses WHERE id=:id AND account_id=:owner")
                .param("id", id)
                .param("owner", owner)
                .update());
    }

    // Reusable column list for SELECT queries on subscriptions.
    private static final String SUB_COLS = "id,name,amount,category,cycle,next_payment,anchor_day,method,auto_pay,active";

    // Lists all subscriptions for the account ordered by soonest renewal first.
    public List<Subscription> subs(UUID owner) {
        return db.sql("SELECT " + SUB_COLS + " FROM subscriptions WHERE account_id=:owner ORDER BY next_payment,id")
                .param("owner", owner)
                .query(Subscription.class)
                .list();
    }

    // Finds a single subscription scoped to the owner.
    // When lock=true, appends FOR UPDATE to lock the row inside a transaction and avoid race conditions.
    private Subscription find(UUID owner, UUID id, boolean lock) {
        return db.sql("SELECT " + SUB_COLS + " FROM subscriptions WHERE account_id=:owner AND id=:id" + (lock ? " FOR UPDATE" : ""))
                .param("owner", owner)
                .param("id", id)
                .query(Subscription.class)
                .optional()
                .orElseThrow(FinanceService::missing);
    }

    // Creates a subscription and saves nextPayment's day-of-month as anchor_day.
    public Subscription addSub(UUID owner, SubscriptionInput input) {
        validate(input.category(), input.method(), input.nextPayment());
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO subscriptions(id,account_id,name,amount,category,cycle,next_payment,anchor_day,method,auto_pay,active) VALUES(:id,:owner,:name,:amount,:category,:cycle,:next,:anchor,:method,:auto,:active)")
                .param("id", id)
                .param("owner", owner)
                .param("name", input.name().strip())
                .param("amount", input.amount())
                .param("category", input.category())
                .param("cycle", input.cycle().name())
                .param("next", input.nextPayment())
                .param("anchor", input.nextPayment().getDayOfMonth())
                .param("method", input.method())
                .param("auto", input.autoPay())
                .param("active", input.active())
                .update();
        return find(owner, id, false);
    }

    // Updates a subscription inside a transaction.
    // Keeps the existing anchor_day unless the user explicitly changed nextPayment.
    @Transactional
    public Subscription updateSub(UUID owner, UUID id, SubscriptionInput input) {
        validate(input.category(), input.method(), input.nextPayment());
        Subscription old = find(owner, id, true);
        int anchor = old.nextPayment().equals(input.nextPayment())
                ? old.anchorDay()
                : input.nextPayment().getDayOfMonth();
        check(db.sql("UPDATE subscriptions SET name=:name,amount=:amount,category=:category,cycle=:cycle,next_payment=:next,anchor_day=:anchor,method=:method,auto_pay=:auto,active=:active WHERE id=:id AND account_id=:owner")
                .param("id", id)
                .param("owner", owner)
                .param("name", input.name().strip())
                .param("amount", input.amount())
                .param("category", input.category())
                .param("cycle", input.cycle().name())
                .param("next", input.nextPayment())
                .param("anchor", anchor)
                .param("method", input.method())
                .param("auto", input.autoPay())
                .param("active", input.active())
                .update());
        return find(owner, id, false);
    }

    // Deletes a subscription (cascades to subscription_payments; linked expenses remain with expense_id set to null in payment history).
    public void deleteSub(UUID owner, UUID id) {
        check(db.sql("DELETE FROM subscriptions WHERE id=:id AND account_id=:owner")
                .param("id", id)
                .param("owner", owner)
                .update());
    }

    // Computes the next renewal date while preserving end-of-month anchors
    // (for example Jan 31 -> Feb 28 -> Mar 31).
    static LocalDate nextDate(LocalDate date, Cycle cycle, int anchor) {
        if (cycle == Cycle.WEEKLY) {
            return date.plusWeeks(1);
        }
        YearMonth next = YearMonth.from(date).plusMonths(switch (cycle) {
            case MONTHLY -> 1;
            case QUARTERLY -> 3;
            case YEARLY -> 12;
            default -> throw new IllegalStateException();
        });
        return next.atDay(Math.min(anchor, next.lengthOfMonth()));
    }

    // Manually confirms a subscription renewal as paid in one atomic transaction:
    // 1) locks the subscription row, 2) checks it is active and scheduledDate matches nextPayment,
    // 3) creates an expense, 4) inserts a payment history row, and 5) advances next_payment.
    @Transactional
    public Subscription markPaid(UUID owner, UUID id, PaymentInput input) {
        Subscription sub = find(owner, id, true);
        if (!sub.active() || !sub.nextPayment().equals(input.scheduledDate())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Payment schedule changed or subscription paused");
        }
        validate(sub.category(), sub.method(), input.paidDate());
        if (input.paidDate().isAfter(LocalDate.now())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Paid date cannot be in the future");
        }
        Expense expense = addExpense(owner, new ExpenseInput(
                sub.name(), sub.amount(), sub.category(), input.paidDate(), sub.method()
        ));
        db.sql("INSERT INTO subscription_payments(id,account_id,subscription_id,scheduled_date,amount,paid_date,expense_id) VALUES(:id,:owner,:sub,:scheduled,:amount,:paid,:expense)")
                .param("id", UUID.randomUUID())
                .param("owner", owner)
                .param("sub", id)
                .param("scheduled", input.scheduledDate())
                .param("amount", sub.amount())
                .param("paid", input.paidDate())
                .param("expense", expense.id())
                .update();
        db.sql("UPDATE subscriptions SET next_payment=:next WHERE id=:id AND account_id=:owner")
                .param("next", nextDate(sub.nextPayment(), sub.cycle(), sub.anchorDay()))
                .param("id", id)
                .param("owner", owner)
                .update();
        return find(owner, id, false);
    }

    // Lists all manually confirmed subscription payments for the account, newest first.
    public List<Payment> payments(UUID owner) {
        return db.sql("SELECT id,subscription_id,scheduled_date,paid_date,amount,expense_id FROM subscription_payments WHERE account_id=:owner ORDER BY paid_date DESC")
                .param("owner", owner)
                .query(Payment.class)
                .list();
    }
}

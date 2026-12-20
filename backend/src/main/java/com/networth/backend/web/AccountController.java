package com.networth.backend.web;

import com.networth.backend.dto.AccountDto.AccountView;
import com.networth.backend.dto.AccountDto.AddTransactionRequest;
import com.networth.backend.dto.AccountDto.SetTxnTypeRequest;
import com.networth.backend.dto.AccountDto.TransactionSummary;
import com.networth.backend.dto.AccountDto.TransactionView;
import com.networth.backend.dto.AccountDto.UpdateAccountRequest;
import com.networth.backend.dto.AccountDto.UpdateCashBalanceRequest;
import com.networth.backend.dto.AccountDto.UpdateTransactionRequest;
import com.networth.backend.dto.AccountDto.UpdateVisibilityRequest;
import com.networth.backend.service.AccountService;
import com.networth.backend.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api")
public class AccountController {

    private final AccountService accountService;
    private final AuthService authService;

    public AccountController(AccountService accountService, AuthService authService) {
        this.accountService = accountService;
        this.authService = authService;
    }

    @GetMapping("/accounts")
    public List<AccountView> accounts(@AuthenticationPrincipal String email) {
        return accountService.listAccounts(authService.requireUser(email).getId());
    }

    /** All accounts including hidden ones (Tracking settings page). */
    @GetMapping("/accounts/all")
    public List<AccountView> allAccounts(@AuthenticationPrincipal String email) {
        return accountService.listAllAccounts(authService.requireUser(email).getId());
    }

    /** Show/hide an account — hidden drops out of the dashboard + net-worth totals. */
    @PutMapping("/accounts/{id}/visibility")
    public AccountView setVisible(@AuthenticationPrincipal String email,
                                  @PathVariable Long id,
                                  @Valid @RequestBody UpdateVisibilityRequest request) {
        return accountService.setVisible(authService.requireUser(email).getId(), id, request);
    }

    /** Rename and/or re-categorize an account. */
    @PutMapping("/accounts/{id}")
    public AccountView updateAccount(@AuthenticationPrincipal String email,
                                     @PathVariable Long id,
                                     @Valid @RequestBody UpdateAccountRequest request) {
        return accountService.updateAccount(authService.requireUser(email).getId(), id, request);
    }

    /** Set or clear the editable cash balance held in an account. */
    @PutMapping("/accounts/{id}/cash-balance")
    public AccountView updateCashBalance(@AuthenticationPrincipal String email,
                                         @PathVariable Long id,
                                         @RequestBody UpdateCashBalanceRequest request) {
        return accountService.updateCashBalance(authService.requireUser(email).getId(), id, request);
    }

    /** Pending transactions in investment accounts only (Investments overview card). */
    @GetMapping("/transactions/pending-investments")
    public List<TransactionView> pendingInvestmentTrades(@AuthenticationPrincipal String email) {
        return accountService.listPendingInvestmentTrades(authService.requireUser(email).getId());
    }

    /** accountId optional: omit to get transactions across all accounts. */
    @GetMapping("/transactions")
    public List<TransactionView> transactions(@AuthenticationPrincipal String email,
                                              @RequestParam(required = false) Long accountId,
                                              @RequestParam(defaultValue = "100") int limit) {
        return accountService.listTransactions(authService.requireUser(email).getId(), accountId, Math.min(limit, 500));
    }

    /** Cash-flow totals (manual rows + auto-classified Plaid rows). accountId optional. */
    @GetMapping("/transactions/summary")
    public TransactionSummary transactionSummary(@AuthenticationPrincipal String email,
                                                 @RequestParam(required = false) Long accountId) {
        return accountService.transactionSummary(authService.requireUser(email).getId(), accountId);
    }

    /** Record a manual deposit/withdrawal (manual accounts only). */
    @PostMapping("/transactions")
    @ResponseStatus(HttpStatus.CREATED)
    public TransactionView addTransaction(@AuthenticationPrincipal String email,
                                          @Valid @RequestBody AddTransactionRequest request) {
        return accountService.addManualTransaction(authService.requireUser(email).getId(), request);
    }

    /** Edit a manual transaction row (Plaid rows are sync-owned). */
    @PutMapping("/transactions/{id}")
    public TransactionView updateTransaction(@AuthenticationPrincipal String email,
                                             @PathVariable Long id,
                                             @Valid @RequestBody UpdateTransactionRequest request) {
        return accountService.updateManualTransaction(authService.requireUser(email).getId(), id, request);
    }

    /** Delete a manual transaction row. */
    @DeleteMapping("/transactions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteTransaction(@AuthenticationPrincipal String email, @PathVariable Long id) {
        accountService.deleteManualTransaction(authService.requireUser(email).getId(), id);
    }

    /** Override the cash-flow type: DEPOSIT / WITHDRAWAL / null = back to automatic. */
    @PutMapping("/transactions/{id}/type")
    public TransactionView setTxnType(@AuthenticationPrincipal String email,
                                      @PathVariable Long id,
                                      @RequestBody SetTxnTypeRequest request) {
        return accountService.setTxnType(authService.requireUser(email).getId(), id, request.txnType());
    }
}
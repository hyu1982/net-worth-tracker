package com.networth.backend.web;

import com.networth.backend.service.AuthService;
import com.networth.backend.service.FidelityTaxLotsImportService;
import com.networth.backend.service.ImportService;
import com.networth.backend.service.ImportService.ImportSummary;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/import")
public class ImportController {

    private final ImportService importService;
    private final AuthService authService;
    private final FidelityTaxLotsImportService fidelityTaxLotsImportService;

    public ImportController(ImportService importService, AuthService authService,
                            FidelityTaxLotsImportService fidelityTaxLotsImportService) {
        this.importService = importService;
        this.authService = authService;
        this.fidelityTaxLotsImportService = fidelityTaxLotsImportService;
    }

    /**
     * Fidelity "Tax Lots" CSV exports (multiple files at once). Matches each
     * file's account by name, imports the purchase lots, re-aggregates the
     * position, and infers per-account cash from the Plaid daily balance.
     * Idempotent — re-importing the same files is safe.
     */
    @PostMapping("/fidelity-tax-lots")
    public FidelityTaxLotsImportService.ImportResult importFidelityTaxLots(
            @AuthenticationPrincipal String email,
            @RequestParam("files") List<MultipartFile> files) {
        return fidelityTaxLotsImportService.importFiles(authService.requireUser(email).getId(), files);
    }

    /**
     * HSBC/Pershing export import. Holdings file required; history file optional.
     * Creates or updates the manual "HSBC Brokerage" account with holdings,
     * price history, and dividend/trade activities.
     */
    @PostMapping("/hsbc")
    public ImportSummary importHsbc(@AuthenticationPrincipal String email,
                                    @RequestParam("holdings") MultipartFile holdings,
                                    @RequestParam(value = "history", required = false) MultipartFile history) {
        return importService.importHsbc(authService.requireUser(email).getId(), holdings, history);
    }

    /**
     * Generic Symbol,Date,Price[,Type] file (CSV or XLSX).
     * benchmark=true flags the symbols as indices for comparison tracking.
     */
    @PostMapping("/prices")
    public ImportSummary importPrices(@RequestParam("file") MultipartFile file,
                                      @RequestParam(name = "benchmark", defaultValue = "false") boolean benchmark) {
        return importService.importPrices(file, benchmark);
    }
}
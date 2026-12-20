package com.networth.backend.web;

import com.networth.backend.dto.SalesHistoryDto.SalesHistoryRow;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.SalesHistoryService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** Combined sale history across metals and options ledgers. */
@RestController
@RequestMapping("/api/sales-history")
public class SalesHistoryController {

    private final SalesHistoryService salesHistoryService;
    private final AuthService authService;

    public SalesHistoryController(SalesHistoryService salesHistoryService, AuthService authService) {
        this.salesHistoryService = salesHistoryService;
        this.authService = authService;
    }

    @GetMapping
    public List<SalesHistoryRow> list(@AuthenticationPrincipal String email) {
        return salesHistoryService.list(authService.requireUser(email).getId());
    }
}
package com.networth.backend.web;

import com.networth.backend.dto.OptionDto.AddOptionRequest;
import com.networth.backend.dto.OptionDto.OptionReport;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.OptionService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.HttpStatus;

/** Options trade ledger — calls/puts with derived positions and P&L. */
@RestController
@RequestMapping("/api/options")
public class OptionController {

    private final OptionService optionService;
    private final AuthService authService;

    public OptionController(OptionService optionService, AuthService authService) {
        this.optionService = optionService;
        this.authService = authService;
    }

    private Long userId(String email) {
        return authService.requireUser(email).getId();
    }

    @GetMapping
    public OptionReport report(@AuthenticationPrincipal String email) {
        return optionService.report(userId(email));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public OptionReport add(@AuthenticationPrincipal String email,
                            @Valid @RequestBody AddOptionRequest request) {
        return optionService.add(userId(email), request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal String email, @PathVariable Long id) {
        optionService.delete(userId(email), id);
    }
}
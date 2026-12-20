package com.networth.backend.web;

import com.networth.backend.dto.NetWorthDto.Point;
import com.networth.backend.dto.NetWorthDto.Summary;
import com.networth.backend.service.AuthService;
import com.networth.backend.service.NetWorthService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/net-worth")
public class NetWorthController {

    private final NetWorthService netWorthService;
    private final AuthService authService;

    public NetWorthController(NetWorthService netWorthService, AuthService authService) {
        this.netWorthService = netWorthService;
        this.authService = authService;
    }

    /** Current net worth; records today's snapshot. */
    @GetMapping
    public Summary summary(@AuthenticationPrincipal String email) {
        return netWorthService.summary(authService.requireUser(email));
    }

    /** Snapshot history for the chart. */
    @GetMapping("/history")
    public List<Point> history(@AuthenticationPrincipal String email) {
        return netWorthService.history(authService.requireUser(email));
    }
}
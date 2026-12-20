package com.networth.backend.service;

import com.networth.backend.dto.MetalDto.MetalTransactionView;
import com.networth.backend.dto.MetalDto.MetalView;
import com.networth.backend.dto.OptionDto.OptionReport;
import com.networth.backend.dto.OptionDto.OptionTxnView;
import com.networth.backend.dto.SalesHistoryDto.SalesHistoryRow;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Combined sale history across the metals and options ledgers — one
 * tax-ready view of every sale and its realized P&L.
 */
@Service
public class SalesHistoryService {

    private final MetalService metalService;
    private final OptionService optionService;

    public SalesHistoryService(MetalService metalService, OptionService optionService) {
        this.metalService = metalService;
        this.optionService = optionService;
    }

    public List<SalesHistoryRow> list(Long userId) {
        List<SalesHistoryRow> rows = new ArrayList<>();

        for (MetalView m : metalService.list(userId)) {
            String metalName = m.name() != null && !m.name().isBlank() ? m.name()
                    : (m.symbol() != null ? m.symbol() : "Metal");
            String item = metalName + (m.symbol() != null ? " (" + m.symbol() + ")" : "");
            for (MetalTransactionView t : m.transactions()) {
                if ("sale".equals(t.kind())) {
                    rows.add(new SalesHistoryRow("Metals", metalName, item, t.date(), t.description(),
                            t.quantity(), t.unit(), t.amount(), t.realizedPL()));
                }
            }
        }

        OptionReport report = optionService.report(userId);
        for (OptionTxnView t : report.transactions()) {
            if ("SELL".equals(t.action())) {
                String strike = t.strike() != null
                        ? t.strike().stripTrailingZeros().toPlainString() : "?";
                String item = t.underlying() + " " + strike + " " + t.optionType()
                        + " exp " + t.expiration();
                BigDecimal proceeds = t.premium() != null && t.contracts() != null
                        ? t.premium().multiply(BigDecimal.valueOf(100L * t.contracts()))
                        : null;
                rows.add(new SalesHistoryRow("Options", "Options", item, t.tradeDate(), t.description(),
                        BigDecimal.valueOf(t.contracts()), "ct", proceeds, t.realizedPL()));
            }
        }

        rows.sort(Comparator.comparing(SalesHistoryRow::date, Comparator.reverseOrder()));
        return rows;
    }
}
package com.networth.backend.service;

import com.networth.backend.domain.OtherAsset;
import com.networth.backend.dto.OtherAssetDto.AssetView;
import com.networth.backend.dto.OtherAssetDto.UpsertAssetRequest;
import com.networth.backend.repo.OtherAssetRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * General manually tracked assets outside the other ledgers (vehicles,
 * collectibles, life-insurance cash value, loans receivable, tax refunds,
 * business interests, …). Flat estimated values; included assets sum into
 * net worth via totalForNetWorth().
 */
@Service
public class OtherAssetService {

    private final OtherAssetRepository repo;

    public OtherAssetService(OtherAssetRepository repo) {
        this.repo = repo;
    }

    // ==================== queries ====================

    public List<AssetView> list(Long userId) {
        return repo.findByUserIdOrderByIdAsc(userId).stream()
                .map(this::toView)
                .toList();
    }

    /** Sum of this user's included assets — feeds net worth. */
    public BigDecimal totalForNetWorth(Long userId) {
        return repo.findByUserIdOrderByIdAsc(userId).stream()
                .filter(OtherAsset::isIncludeInNetWorth)
                .map(OtherAsset::getEstimatedValue)
                .filter(java.util.Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    // ==================== mutations ====================

    @Transactional
    public AssetView create(Long userId, UpsertAssetRequest request) {
        OtherAsset asset = new OtherAsset();
        asset.setUserId(userId);
        apply(asset, request, true);
        asset.setCreatedAt(Instant.now());
        asset.setUpdatedAt(Instant.now());
        repo.save(asset);
        return toView(asset);
    }

    @Transactional
    public AssetView update(Long userId, Long id, UpsertAssetRequest request) {
        OtherAsset asset = require(userId, id);
        apply(asset, request, false);
        asset.setUpdatedAt(Instant.now());
        repo.save(asset);
        return toView(asset);
    }

    @Transactional
    public void delete(Long userId, Long id) {
        repo.delete(require(userId, id));
    }

    /** Flip the per-asset include-in-net-worth flag. */
    @Transactional
    public AssetView setIncludeInNetWorth(Long userId, Long id, boolean include) {
        OtherAsset asset = require(userId, id);
        asset.setIncludeInNetWorth(include);
        asset.setUpdatedAt(Instant.now());
        repo.save(asset);
        return toView(asset);
    }

    // ==================== helpers ====================

    private OtherAsset require(Long userId, Long id) {
        OtherAsset asset = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Asset not found"));
        if (asset.getUserId() == null || !asset.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Asset not found");
        }
        return asset;
    }

    private void apply(OtherAsset asset, UpsertAssetRequest request, boolean creating) {
        asset.setName(request.name().trim());
        String category = trimToNull(request.category());
        asset.setCategory(category != null ? category : "Other");
        asset.setEstimatedValue(request.estimatedValue());
        asset.setNotes(trimToNull(request.notes()));
        if (request.includeInNetWorth() != null || creating) {
            asset.setIncludeInNetWorth(request.includeInNetWorth() != null
                    ? request.includeInNetWorth() : true);
        }
    }

    private AssetView toView(OtherAsset asset) {
        return new AssetView(asset.getId(), asset.getName(), asset.getCategory(),
                asset.getEstimatedValue(), asset.getNotes(), asset.isIncludeInNetWorth());
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }
}
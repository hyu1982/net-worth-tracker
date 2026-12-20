package com.networth.backend.repo;

import com.networth.backend.domain.OtherAsset;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface OtherAssetRepository extends JpaRepository<OtherAsset, Long> {
    List<OtherAsset> findAllByOrderByIdAsc();

    // ---- multi-tenancy (V33) ----
    List<OtherAsset> findByUserIdOrderByIdAsc(Long userId);
}
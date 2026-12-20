package com.networth.backend.repo;

import com.networth.backend.domain.RealEstateProperty;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface RealEstatePropertyRepository extends JpaRepository<RealEstateProperty, Long> {
    List<RealEstateProperty> findAllByOrderByIdAsc();

    // ---- multi-tenancy (V33) ----
    List<RealEstateProperty> findByUserIdOrderByIdAsc(Long userId);
}
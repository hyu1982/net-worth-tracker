package com.networth.backend.repo;

import com.networth.backend.domain.UserSecurityTracking;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface UserSecurityTrackingRepository
        extends JpaRepository<UserSecurityTracking, UserSecurityTracking.Pk> {

    List<UserSecurityTracking> findByUserId(Long userId);

    Optional<UserSecurityTracking> findByUserIdAndSecurityId(Long userId, Long securityId);

    long countBySecurityIdAndTrackedFalse(Long securityId);
}
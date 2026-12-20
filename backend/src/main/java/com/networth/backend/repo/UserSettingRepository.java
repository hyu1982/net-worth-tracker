package com.networth.backend.repo;

import com.networth.backend.domain.UserSetting;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface UserSettingRepository extends JpaRepository<UserSetting, UserSetting.Pk> {

    Optional<UserSetting> findByUserIdAndKey(Long userId, String key);
}
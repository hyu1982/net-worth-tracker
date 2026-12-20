package com.networth.backend.repo;

import com.networth.backend.domain.AppSetting;
import org.springframework.data.jpa.repository.JpaRepository;

/** GLOBAL app settings (instance policies) — see UserSettingRepository for
 *  per-user preferences (V34 split). */
public interface AppSettingRepository extends JpaRepository<AppSetting, String> {
}
package com.networth.backend.repo;

import com.networth.backend.domain.RealEstateExpense;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface RealEstateExpenseRepository extends JpaRepository<RealEstateExpense, Long> {
    List<RealEstateExpense> findByPropertyIdOrderByExpenseDateDescIdDesc(Long propertyId);
    void deleteByPropertyId(Long propertyId);
}
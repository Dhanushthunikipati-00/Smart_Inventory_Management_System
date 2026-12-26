package com.example.inventory;

import java.math.BigDecimal;

public record Product(long id, String name, String sku, long categoryId, String category,
                      BigDecimal price, int quantity, int threshold, boolean alertRead,
                      boolean hasPhoto) {

    public enum Status { IN_STOCK, LOW_STOCK, OUT_OF_STOCK }

    public Status getStatus() {
        return statusOf(quantity, threshold);
    }

    static Status statusOf(int quantity, int threshold) {
        if (quantity == 0) return Status.OUT_OF_STOCK;
        return quantity <= threshold ? Status.LOW_STOCK : Status.IN_STOCK;
    }
}

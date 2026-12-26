package com.example.inventory;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public record Inventory(Store store, List<Category> categories, List<Product> products, Summary summary) {
    public record Store(String name, int defaultThreshold) {}
    public record Category(long id, String name) {}
    public record Movement(long id, long productId, String productName, String sku, String kind,
                           int delta, int balance, String note, Instant createdAt) {}

    public record Summary(int totalProducts, BigDecimal inventoryValue, int lowStock, int outOfStock,
                          int unread) {
        static Summary from(List<Product> products) {
            BigDecimal value = BigDecimal.ZERO;
            int low = 0, out = 0, unread = 0;
            for (Product product : products) {
                value = value.add(product.price().multiply(BigDecimal.valueOf(product.quantity())));
                switch (product.getStatus()) {
                    case IN_STOCK -> { continue; }
                    case LOW_STOCK -> low++;
                    case OUT_OF_STOCK -> out++;
                }
                if (!product.alertRead()) unread++;
            }
            return new Summary(products.size(), value, low, out, unread);
        }
    }
}

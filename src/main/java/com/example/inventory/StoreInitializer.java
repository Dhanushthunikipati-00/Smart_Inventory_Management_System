package com.example.inventory;

import static com.example.inventory.Requests.*;

import java.io.IOException;
import java.math.BigDecimal;
import java.util.HashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class StoreInitializer implements ApplicationRunner {
    private final JdbcClient db;
    private final InventoryService service;
    private final boolean demo;

    StoreInitializer(JdbcClient db, InventoryService service, @Value("${inventory.demo-data}") boolean demo) {
        this.db = db;
        this.service = service;
        this.demo = demo;
    }

    @Override
    @Transactional(rollbackFor = IOException.class)
    public void run(ApplicationArguments args) throws IOException {
        // Store creation marks first launch. An emptied catalog stays empty on restart.
        if (db.sql("SELECT COUNT(*) FROM store").query(Integer.class).single() != 0) return;
        db.sql("INSERT INTO store VALUES (1, 'Main Store', 10)").update();
        if (!demo) return;

        var categories = new HashMap<String, Long>();
        var products = new HashMap<String, Long>();
        try (var reader = new ClassPathResource("demo/products.tsv").getInputStream()) {
            for (String line : new String(reader.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8)
                    .lines().skip(1).toList()) {
                String[] row = line.split("\t");
                long category = categories.computeIfAbsent(row[3], name -> service.createCategory(name).id());
                Product product = service.createProduct(new ProductInput(row[1], row[2], category, null,
                        new BigDecimal(row[4]), Integer.valueOf(row[5]), Integer.valueOf(row[6]), null));
                byte[] photo = new ClassPathResource("demo/" + row[0] + ".webp").getContentAsByteArray();
                db.sql("UPDATE products SET photo = ?, photo_type = 'image/webp' WHERE id = ?")
                        .params(photo, product.id()).update();
                products.put(product.sku(), product.id());
            }
        }
        service.adjust(products.get("HOM-002"), new Adjustment(Direction.IN, 12, "Supplier delivery"));
        service.adjust(products.get("ACC-001"), new Adjustment(Direction.OUT, 4, "Online order"));
        service.adjust(products.get("ELC-001"), new Adjustment(Direction.IN, 20, "Restock"));
        service.adjust(products.get("FTW-001"), new Adjustment(Direction.OUT, 6, "In-store sales"));
    }
}

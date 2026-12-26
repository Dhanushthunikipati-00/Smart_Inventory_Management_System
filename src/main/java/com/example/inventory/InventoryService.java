package com.example.inventory;

import static com.example.inventory.Inventory.*;
import static com.example.inventory.Requests.*;
import static org.springframework.http.HttpStatus.*;

import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Transactional
public class InventoryService {
    private final JdbcClient db;

    private static final String PRODUCTS = """
            SELECT p.id, p.name, p.sku, p.category_id, c.name AS category, p.price, p.quantity,
                   p.threshold, p.alert_read, (p.photo IS NOT NULL) AS has_photo
              FROM products p JOIN categories c ON c.id = p.category_id
            """;

    public InventoryService(JdbcClient db) {
        this.db = db;
    }

    @Transactional(readOnly = true)
    public Inventory inventory() {
        Store store = db.sql("SELECT name, default_threshold FROM store").query(Store.class).single();
        List<Category> categories = db.sql("SELECT id, name FROM categories ORDER BY name")
                .query(Category.class).list();
        List<Product> products = db.sql(PRODUCTS + " ORDER BY p.id DESC").query(Product.class).list();
        return new Inventory(store, categories, products, Summary.from(products));
    }

    public void updateStore(StoreInput input) {
        db.sql("UPDATE store SET name = ?, default_threshold = ?")
                .params(input.name().strip(), input.defaultThreshold()).update();
    }

    public Category createCategory(String name) {
        var key = new GeneratedKeyHolder();
        db.sql("INSERT INTO categories(name) VALUES (?)").param(name.strip()).update(key, "id");
        return new Category(key.getKey().longValue(), name.strip());
    }

    public void renameCategory(long id, String name) {
        int count = db.sql("UPDATE categories SET name = ? WHERE id = ?").params(name.strip(), id).update();
        if (count == 0) throw new ResponseStatusException(NOT_FOUND, "Category not found.");
    }

    public void deleteCategory(long id) {
        int count = db.sql("DELETE FROM categories WHERE id = ?").param(id).update();
        if (count == 0) throw new ResponseStatusException(NOT_FOUND, "Category not found.");
    }

    @Transactional(readOnly = true)
    public Product product(long id) {
        return db.sql(PRODUCTS + " WHERE p.id = ?").param(id).query(Product.class).optional()
                .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "Product not found."));
    }

    // Lock only the product being changed and read its latest balance in the same transaction.
    private Product lockProduct(long id) {
        db.sql("SELECT id FROM products WHERE id = ? FOR UPDATE").param(id).query(Long.class).optional()
                .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "Product not found."));
        return product(id);
    }

    // A category added in the product form belongs to the same transaction.
    private long resolveCategory(ProductInput input) {
        if (input.categoryId() != null && input.newCategory() == null) return input.categoryId();
        if (input.categoryId() == null && input.newCategory() != null && !input.newCategory().isBlank()) {
            return createCategory(input.newCategory()).id();
        }
        throw new ResponseStatusException(BAD_REQUEST, "Choose an existing category or enter a new one.");
    }

    public Product createProduct(ProductInput input) {
        if (input.quantity() == null) {
            throw new ResponseStatusException(BAD_REQUEST, "Opening quantity is required.");
        }
        var key = new GeneratedKeyHolder();
        db.sql("""
                INSERT INTO products(name, sku, category_id, price, quantity, threshold)
                VALUES (?, ?, ?, ?, ?, ?)
                """).params(input.name().strip(), input.normalizedSku(), resolveCategory(input),
                        input.price(), input.quantity(), input.threshold()).update(key, "id");
        long id = key.getKey().longValue();
        updatePhoto(id, input.photo());
        Product product = product(id);
        recordMovement(product, "OPENING", product.quantity(), product.quantity(), "");
        return product;
    }

    public Product editProduct(long id, ProductInput input) {
        if (input.quantity() != null) {
            throw new ResponseStatusException(BAD_REQUEST, "Use a stock adjustment to change the quantity.");
        }
        Product current = lockProduct(id);
        db.sql("""
                UPDATE products SET name = ?, sku = ?, category_id = ?, price = ?,
                                    threshold = ?, alert_read = ? WHERE id = ?
                """).params(input.name().strip(), input.normalizedSku(), resolveCategory(input), input.price(),
                        input.threshold(), keepRead(current, current.quantity(), input.threshold()), id).update();
        updatePhoto(id, input.photo());
        return product(id);
    }

    public void deleteProduct(long id) {
        Product current = lockProduct(id);
        recordMovement(current, "REMOVED", -current.quantity(), 0, "Product deleted");
        db.sql("DELETE FROM products WHERE id = ?").param(id).update();
    }

    public Product adjust(long id, Adjustment input) {
        Product current = lockProduct(id);
        int delta = input.kind() == Direction.IN ? input.units() : -input.units();
        int balance = current.quantity() + delta;
        if (balance < 0) {
            throw new ResponseStatusException(CONFLICT, "Only " + current.quantity() + " units are available.");
        }
        if (balance > 999999999) {
            throw new ResponseStatusException(CONFLICT, "Stock cannot exceed 999,999,999 units.");
        }
        db.sql("UPDATE products SET quantity = ?, alert_read = ? WHERE id = ?")
                .params(balance, keepRead(current, balance, current.threshold()), id).update();
        recordMovement(current, input.kind().name(), delta, balance,
                input.note() == null ? "" : input.note().strip());
        return product(id);
    }

    private void recordMovement(Product product, String kind, int delta, int balance, String note) {
        db.sql("""
                INSERT INTO movements(product_id, product_name, sku, kind, delta, balance, note)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """).params(product.id(), product.name(), product.sku(), kind, delta, balance, note).update();
    }

    @Transactional(readOnly = true)
    public List<Movement> movements() {
        return db.sql("SELECT * FROM movements ORDER BY id DESC").query(Movement.class).list();
    }

    // Acknowledgment lasts until the status changes, including escalation from low to empty.
    private boolean keepRead(Product current, int quantity, int threshold) {
        return current.alertRead() && current.getStatus() == Product.statusOf(quantity, threshold);
    }

    @Transactional(readOnly = true)
    public List<Product> notifications() {
        return db.sql(PRODUCTS + " WHERE p.quantity <= p.threshold ORDER BY p.quantity, p.id DESC")
                .query(Product.class).list();
    }

    public void markRead() {
        db.sql("UPDATE products SET alert_read = TRUE WHERE quantity <= threshold").update();
    }

    record Photo(byte[] data, String type) {}

    @Transactional(readOnly = true)
    public Photo photo(long id) {
        return db.sql("SELECT photo, photo_type FROM products WHERE id = ? AND photo IS NOT NULL")
                .param(id).query((row, n) -> new Photo(row.getBytes(1), row.getString(2))).optional()
                .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "Photo not found."));
    }

    private void updatePhoto(long id, byte[] photo) {
        if (photo == null) return;
        if (photo.length == 0) {
            db.sql("UPDATE products SET photo = NULL, photo_type = NULL WHERE id = ?").param(id).update();
        } else {
            if (photo.length < 4 || photo[0] != (byte) 0xff || photo[1] != (byte) 0xd8
                    || photo[2] != (byte) 0xff) {
                throw new ResponseStatusException(BAD_REQUEST, "Choose a JPEG product photo.");
            }
            db.sql("UPDATE products SET photo = ?, photo_type = 'image/jpeg' WHERE id = ?")
                    .params(photo, id).update();
        }
    }
}

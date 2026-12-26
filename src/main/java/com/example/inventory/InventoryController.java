package com.example.inventory;

import static com.example.inventory.Inventory.*;
import static com.example.inventory.Requests.*;
import static org.springframework.http.HttpStatus.*;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class InventoryController {
    private final InventoryService service;

    public InventoryController(InventoryService service) {
        this.service = service;
    }

    @GetMapping("/inventory")
    public Inventory inventory() {
        return service.inventory();
    }

    @PutMapping("/store")
    @ResponseStatus(NO_CONTENT)
    public void updateStore(@Valid @RequestBody StoreInput input) {
        service.updateStore(input);
    }

    @PostMapping("/categories")
    @ResponseStatus(CREATED)
    public Category createCategory(@Valid @RequestBody CategoryInput input) {
        return service.createCategory(input.name());
    }

    @PutMapping("/categories/{id}")
    @ResponseStatus(NO_CONTENT)
    public void renameCategory(@PathVariable long id, @Valid @RequestBody CategoryInput input) {
        service.renameCategory(id, input.name());
    }

    @DeleteMapping("/categories/{id}")
    @ResponseStatus(NO_CONTENT)
    public void deleteCategory(@PathVariable long id) {
        service.deleteCategory(id);
    }

    @GetMapping("/products")
    public List<Product> products() {
        return service.inventory().products();
    }

    @GetMapping("/products/{id}")
    public Product product(@PathVariable long id) {
        return service.product(id);
    }

    @GetMapping("/products/{id}/photo")
    public ResponseEntity<byte[]> photo(@PathVariable long id) {
        var photo = service.photo(id);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(photo.type()))
                .header("X-Content-Type-Options", "nosniff").body(photo.data());
    }

    @PostMapping("/products")
    @ResponseStatus(CREATED)
    public Product createProduct(@Valid @RequestBody ProductInput input) {
        return service.createProduct(input);
    }

    @PutMapping("/products/{id}")
    public Product editProduct(@PathVariable long id, @Valid @RequestBody ProductInput input) {
        return service.editProduct(id, input);
    }

    @DeleteMapping("/products/{id}")
    @ResponseStatus(NO_CONTENT)
    public void deleteProduct(@PathVariable long id) {
        service.deleteProduct(id);
    }

    @PostMapping("/products/{id}/adjustments")
    public Product adjust(@PathVariable long id, @Valid @RequestBody Adjustment input) {
        return service.adjust(id, input);
    }

    @GetMapping("/movements")
    public List<Movement> movements() {
        return service.movements();
    }

    @GetMapping("/notifications")
    public List<Product> notifications() {
        return service.notifications();
    }

    @PostMapping("/notifications/read")
    @ResponseStatus(NO_CONTENT)
    public void markRead() {
        service.markRead();
    }
}

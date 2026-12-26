package com.example.inventory;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.Locale;

final class Requests {
    private Requests() {}

    record StoreInput(@NotBlank @Size(max = 40) String name,
                      @NotNull @Min(0) @Max(999999999) Integer defaultThreshold) {}

    record CategoryInput(@NotBlank @Size(max = 50) String name) {}

    record ProductInput(
            @NotBlank @Size(max = 100) String name,
            @NotBlank @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9._-]{0,31}",
                    message = "must use 1–32 letters, numbers, dots, dashes or underscores") String sku,
            @Positive Long categoryId,
            @Size(max = 50) String newCategory,
            @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal price,
            @Min(0) @Max(999999999) Integer quantity,
            @NotNull @Min(0) @Max(999999999) Integer threshold,
            @Size(max = 256000) byte[] photo) {
        String normalizedSku() {
            return sku.toUpperCase(Locale.ROOT);
        }
    }

    enum Direction { IN, OUT }
    record Adjustment(@NotNull Direction kind, @NotNull @Min(1) @Max(999999999) Integer units,
                      @Size(max = 240) String note) {}
}

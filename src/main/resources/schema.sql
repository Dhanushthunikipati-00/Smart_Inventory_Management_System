CREATE TABLE IF NOT EXISTS store (
    id INT PRIMARY KEY CHECK (id = 1),
    name VARCHAR(40) NOT NULL,
    default_threshold INT NOT NULL CHECK (default_threshold >= 0)
);

CREATE TABLE IF NOT EXISTS categories (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR_IGNORECASE(50) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS products (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    sku VARCHAR(32) NOT NULL UNIQUE,
    category_id BIGINT NOT NULL REFERENCES categories(id),
    price DECIMAL(12, 2) NOT NULL CHECK (price >= 0),
    quantity INT NOT NULL CHECK (quantity >= 0),
    threshold INT NOT NULL CHECK (threshold >= 0),
    alert_read BOOLEAN NOT NULL DEFAULT FALSE,
    photo BLOB,
    photo_type VARCHAR(20)
);

-- Retain the original identifiers and labels even when a product is deleted or renamed.
CREATE TABLE IF NOT EXISTS movements (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id BIGINT NOT NULL,
    product_name VARCHAR(100) NOT NULL,
    sku VARCHAR(32) NOT NULL,
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('OPENING', 'IN', 'OUT', 'REMOVED')),
    delta INT NOT NULL,
    balance INT NOT NULL CHECK (balance >= 0),
    note VARCHAR(240) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

package com.example.inventory;

import static com.example.inventory.Requests.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.math.BigDecimal;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:inventory-tests;DB_CLOSE_DELAY=-1",
        "inventory.demo-data=false"
})
@AutoConfigureMockMvc
class InventoryApplicationTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcClient db;
    @Autowired InventoryService service;
    private long category;

    @BeforeEach
    void setup() {
        db.sql("DELETE FROM movements").update();
        db.sql("DELETE FROM products").update();
        db.sql("DELETE FROM categories").update();
        category = service.createCategory("Tools").id();
    }

    private Product product(int quantity) {
        return service.createProduct(new ProductInput("Hammer", "hm-001", category, null,
                new BigDecimal("9.95"), quantity, 5, null));
    }

    @Test
    void servesDashboardAndEmptyCatalog() throws Exception {
        mvc.perform(get("/")).andExpect(status().isOk());
        mvc.perform(get("/api/inventory"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.products").isEmpty())
                .andExpect(jsonPath("$.summary.inventoryValue").value(0));
    }

    @Test
    void productAndOpeningBalanceUseNormalizedSkuAndExactPrice() throws Exception {
        String body = """
                {"name":"Hammer","sku":"hm-001","categoryId":%d,"price":9.95,"quantity":7,"threshold":5}
                """.formatted(category);
        mvc.perform(post("/api/products").contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.sku").value("HM-001"))
                .andExpect(jsonPath("$.status").value("IN_STOCK"));
        assertThat(service.inventory().summary().inventoryValue()).isEqualByComparingTo("69.65");
        assertThat(service.movements()).singleElement().satisfies(m -> {
            assertThat(m.kind()).isEqualTo("OPENING");
            assertThat(m.balance()).isEqualTo(7);
        });
        mvc.perform(post("/api/products").contentType(APPLICATION_JSON).content(body.replace("hm", "HM")))
                .andExpect(status().isConflict());
        assertThat(service.movements()).hasSize(1);
    }

    @Test
    void alertsTrackThresholdAcknowledgmentEscalationAndRecovery() throws Exception {
        long id = product(7).id();
        String path = "/api/products/" + id + "/adjustments";
        mvc.perform(post(path).contentType(APPLICATION_JSON)
                        .content("{\"kind\":\"OUT\",\"units\":2,\"note\":\"Sold\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("LOW_STOCK"));
        mvc.perform(get("/api/notifications")).andExpect(jsonPath("$[0].quantity").value(5));
        assertThat(service.inventory().summary().unread()).isOne();
        mvc.perform(post("/api/notifications/read")).andExpect(status().isNoContent());
        service.adjust(id, new Adjustment(Direction.OUT, 1, null));
        assertThat(service.inventory().summary().unread()).isZero();
        service.adjust(id, new Adjustment(Direction.OUT, 4, null));
        assertThat(service.inventory().summary().outOfStock()).isOne();
        assertThat(service.inventory().summary().lowStock()).isZero();
        assertThat(service.inventory().summary().unread()).isOne();
        service.adjust(id, new Adjustment(Direction.IN, 8, "Delivery"));
        assertThat(service.notifications()).isEmpty();
        assertThat(service.movements().getFirst().balance()).isEqualTo(8);
        assertThat(service.movements().getFirst().note()).isEqualTo("Delivery");
    }

    @Test
    void invalidAdjustmentsNeverChangeBalanceOrHistory() throws Exception {
        long id = product(3).id();
        String path = "/api/products/" + id + "/adjustments";
        for (String units : new String[]{"0", "-1", "1.5", "null", "1000000000"}) {
            mvc.perform(post(path).contentType(APPLICATION_JSON)
                    .content("{\"kind\":\"IN\",\"units\":" + units + "}"))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(post(path).contentType(APPLICATION_JSON).content("{\"kind\":\"OUT\",\"units\":4}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.detail").value("Only 3 units are available."));
        mvc.perform(post(path).contentType(APPLICATION_JSON).content("{\"kind\":\"IN\",\"units\":999999999}"))
                .andExpect(status().isConflict());
        assertThat(service.product(id).quantity()).isEqualTo(3);
        assertThat(service.movements()).hasSize(1);
    }

    @Test
    void editsCannotBypassStockHistoryAndThresholdChangesRecomputeAlerts() throws Exception {
        long id = product(6).id();
        String path = "/api/products/" + id;
        String body = """
                {"name":"Updated name","sku":"AB-02","categoryId":%d,"price":15.00,"threshold":6}
                """.formatted(category);
        mvc.perform(put(path).contentType(APPLICATION_JSON).content(body.replace("}", ",\"quantity\":42}")))
                .andExpect(status().isBadRequest());
        mvc.perform(put(path).contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.quantity").value(6)).andExpect(jsonPath("$.status").value("LOW_STOCK"));
        mvc.perform(delete(path)).andExpect(status().isNoContent());
        mvc.perform(get(path)).andExpect(status().isNotFound());
        assertThat(service.notifications()).isEmpty();
        assertThat(service.movements()).extracting(Inventory.Movement::productName)
                .containsExactly("Updated name", "Hammer");
        assertThat(service.movements().getFirst().delta()).isEqualTo(-6);
    }

    @Test
    void categoryChangesPreserveProductsAndRejectConflicts() throws Exception {
        long id = product(5).id();
        mvc.perform(post("/api/categories").contentType(APPLICATION_JSON).content("{\"name\":\"TOOLS\"}"))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/categories/" + category).contentType(APPLICATION_JSON)
                .content("{\"name\":\"Hardware\"}")).andExpect(status().isNoContent());
        assertThat(service.product(id).category()).isEqualTo("Hardware");
        mvc.perform(delete("/api/categories/" + category)).andExpect(status().isConflict());
        service.deleteProduct(id);
        mvc.perform(delete("/api/categories/" + category)).andExpect(status().isNoContent());
    }

    @Test
    void newCategoryAndProductCommitOrRollBackTogether() throws Exception {
        product(5);
        String body = """
                {"name":"Mallet","sku":"HM-001","newCategory":"Hardware","price":12.00,"quantity":2,"threshold":0}
                """;
        mvc.perform(post("/api/products").contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isConflict());
        assertThat(service.inventory().categories()).hasSize(1);
        mvc.perform(post("/api/products").contentType(APPLICATION_JSON).content(body.replace("HM-001", "ML-001")))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.category").value("Hardware"));
        assertThat(service.inventory().categories()).hasSize(2);
    }

    @Test
    void malformedPhotoRollsBackProductCreation() throws Exception {
        String body = """
                {"name":"Saw","sku":"S-1","categoryId":%d,"price":12.00,"quantity":2,"threshold":0,"photo":"YWJjZA=="}
                """.formatted(category);
        mvc.perform(post("/api/products").contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());
        assertThat(service.inventory().products()).isEmpty();
        assertThat(service.movements()).isEmpty();
    }

    @Test
    void concurrentWithdrawalsCannotSpendTheSameUnitsTwice() throws Exception {
        long id = product(5).id();
        CyclicBarrier barrier = new CyclicBarrier(2);
        Callable<Integer> withdraw = () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                service.adjust(id, new Adjustment(Direction.OUT, 4, null));
                return 200;
            } catch (ResponseStatusException ex) {
                return ex.getStatusCode().value();
            }
        };
        try (var executor = Executors.newFixedThreadPool(2)) {
            var a = executor.submit(withdraw);
            var b = executor.submit(withdraw);
            assertThat(java.util.List.of(a.get(10, TimeUnit.SECONDS), b.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 409);
        }
        assertThat(service.product(id).quantity()).isEqualTo(1);
        assertThat(service.movements()).hasSize(2);
    }
}

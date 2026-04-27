TRUNCATE TABLE "StockTransaction";
DELETE FROM "Setting" WHERE "key" IN ('fhir_medication_inventory', 'fhir_medication_activity');

import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMedicationDispenseToRows,
  buildMedicationDispensePlan,
  normalizeMedicationInventoryItem,
  syncMedicationInventoryRows,
} from "../../lib/medication-inventory.ts";

const normalizeLabel = (value: string) => value.trim().replace(/\s+/g, " ");

test("normalizeMedicationInventoryItem preserves existing metadata and updates quantity", () => {
  const result = normalizeMedicationInventoryItem(
    {
      id: "item-1",
      quantityOnHand: 8,
    },
    {
      id: "item-1",
      medicationCode: "Paracetamol 500mg",
      name: "Paracetamol",
      form: "Tablet",
      unit: "Tablet",
      strength: "500mg",
      quantityOnHand: 5,
    },
    () => "generated-id"
  );

  assert.equal(result.id, "item-1");
  assert.equal(result.medicationCode, "Paracetamol 500mg");
  assert.equal(result.quantityOnHand, 8);
  assert.equal(result.form, "Tablet");
});

test("syncMedicationInventoryRows emits changes only when quantity changes", () => {
  const result = syncMedicationInventoryRows(
    [
      { id: "item-1", medicationCode: "Paracetamol", quantityOnHand: 12 },
      { id: "item-2", medicationCode: "Cetirizine", quantityOnHand: 4 },
    ],
    [
      { id: "item-1", medicationCode: "Paracetamol", quantityOnHand: 10 },
      { id: "item-2", medicationCode: "Cetirizine", quantityOnHand: 4 },
    ]
  );

  assert.equal(result.normalized.length, 2);
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0]?.delta, 2);
});

test("applyMedicationDispenseToRows deducts stock by inventory id", () => {
  const result = applyMedicationDispenseToRows(
    [
      { id: "item-1", medicationCode: "Paracetamol 500mg", name: "Paracetamol", quantityOnHand: 10 },
    ],
    {
      inventoryId: "item-1",
      medicationCode: "Paracetamol 500mg",
      quantityValue: 3,
    },
    normalizeLabel
  );

  assert.ok(!("error" in result));
  assert.equal(result.currentQty, 10);
  assert.equal(result.nextQty, 7);
  assert.equal(result.updatedRows[0]?.quantityOnHand, 7);
});

test("applyMedicationDispenseToRows blocks overdrawing stock", () => {
  const result = applyMedicationDispenseToRows(
    [
      { id: "item-1", medicationCode: "Paracetamol 500mg", name: "Paracetamol", quantityOnHand: 2 },
    ],
    {
      inventoryId: "item-1",
      medicationCode: "Paracetamol 500mg",
      quantityValue: 3,
    },
    normalizeLabel
  );

  assert.ok("error" in result);
  assert.match(result.error, /Insufficient stock/);
});

test("buildMedicationDispensePlan allocates FEFO across matching batches", () => {
  const result = buildMedicationDispensePlan(
    [
      { id: "late-batch", medicationCode: "Paracetamol 500mg", name: "Paracetamol", form: "Tablet", strength: "500mg", quantityOnHand: 5, batchId: "B2", expiryDate: "2026-10-01" },
      { id: "early-batch", medicationCode: "Paracetamol 500mg", name: "Paracetamol", form: "Tablet", strength: "500mg", quantityOnHand: 4, batchId: "B1", expiryDate: "2026-05-01" },
    ],
    {
      medicationCode: "Paracetamol 500mg",
      strength: "500mg",
      form: "Tablet",
      quantityValue: 7,
    },
    normalizeLabel
  );

  assert.ok(!("error" in result));
  assert.deepEqual(result.allocations, [
    { inventoryId: "early-batch", batchId: "B1", quantityValue: 4 },
    { inventoryId: "late-batch", batchId: "B2", quantityValue: 3 },
  ]);
});

test("buildMedicationDispensePlan rejects insufficient stock", () => {
  const result = buildMedicationDispensePlan(
    [
      { id: "item-1", medicationCode: "Amoxicillin 500mg", name: "Amoxicillin", form: "Capsule", strength: "500mg", quantityOnHand: 2, batchId: "A1", expiryDate: "2026-04-01" },
    ],
    {
      medicationCode: "Amoxicillin 500mg",
      strength: "500mg",
      form: "Capsule",
      quantityValue: 5,
    },
    normalizeLabel
  );

  assert.ok("error" in result);
  assert.match(result.error, /Insufficient stock/);
});

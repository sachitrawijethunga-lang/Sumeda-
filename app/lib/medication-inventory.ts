const firstStringValue = (value: unknown) => {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  return "";
};

const toNumeric = (value: unknown) => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const normalizeMedicationInventoryItem = (
  raw: Record<string, unknown>,
  existing?: Record<string, unknown>,
  createId: () => string = () => crypto.randomUUID()
) => {
  const id = firstStringValue(raw.id) || firstStringValue(existing?.id) || createId();
  const medicationCode =
    firstStringValue(raw.medicationCode) ||
    firstStringValue(raw.name) ||
    firstStringValue(existing?.medicationCode) ||
    firstStringValue(existing?.name);
  const quantityOnHand = toNumeric(raw.quantityOnHand ?? raw.stockQuantity ?? existing?.quantityOnHand);

  return {
    id,
    medicationCode,
    name: firstStringValue(raw.name) || firstStringValue(existing?.name) || medicationCode,
    brand: firstStringValue(raw.brand) || firstStringValue(existing?.brand),
    form: firstStringValue(raw.form) || firstStringValue(existing?.form) || firstStringValue(raw.unit) || "Unit",
    unit: firstStringValue(raw.unit) || firstStringValue(existing?.unit) || firstStringValue(raw.form) || "Unit",
    strength: firstStringValue(raw.strength) || firstStringValue(existing?.strength),
    batchId: firstStringValue(raw.batchId) || firstStringValue(existing?.batchId),
    quantityOnHand,
    purchasePrice: toNumeric(raw.purchasePrice ?? existing?.purchasePrice),
    sellingPrice: toNumeric(raw.sellingPrice ?? existing?.sellingPrice),
    expiryDate: firstStringValue(raw.expiryDate) || firstStringValue(existing?.expiryDate),
    active: raw.active !== false,
    updatedAt: new Date().toISOString(),
  };
};

export const normalizeMedicationLookupKey = (
  value: string,
  labelNormalizer: (value: string) => string
) => {
  return labelNormalizer(value).toLowerCase().replace(/[^a-z0-9]+/g, "");
};

export const syncMedicationInventoryRows = (
  incoming: Record<string, unknown>[],
  existing: Record<string, unknown>[],
  options?: {
    createId?: () => string;
  }
) => {
  const existingMap = new Map(existing.map((row) => [firstStringValue(row.id), row]));
  const normalized = incoming
    .map((row) =>
      normalizeMedicationInventoryItem(row, existingMap.get(firstStringValue(row.id)), options?.createId)
    )
    .filter((row) => firstStringValue(row.medicationCode));

  const changes = normalized.flatMap((item) => {
    const previous = existingMap.get(firstStringValue(item.id));
    const previousQty = toNumeric(previous?.quantityOnHand);
    const nextQty = toNumeric(item.quantityOnHand);
    const delta = nextQty - previousQty;
    if (delta === 0) {
      return [];
    }

    return [
      {
        item,
        previousQty,
        nextQty,
        delta,
      },
    ];
  });

  return { normalized, changes };
};

export const applyMedicationDispenseToRows = (
  inventoryRows: Record<string, unknown>[],
  payload: {
    inventoryId?: string;
    medicationCode: string;
    quantityValue: number;
  },
  labelNormalizer: (value: string) => string
) => {
  const inventoryId = firstStringValue(payload.inventoryId);
  const medicationKey = normalizeMedicationLookupKey(payload.medicationCode, labelNormalizer);
  const idx = inventoryRows.findIndex((row) => {
    if (inventoryId) {
      const rowId = firstStringValue(row.id);
      if (rowId === inventoryId) {
        return true;
      }

      const rowBatchId = firstStringValue(row.batchId);
      if (rowBatchId && rowBatchId === inventoryId) {
        return true;
      }
    }

    const rowMedicationKey = normalizeMedicationLookupKey(
      firstStringValue(row.medicationCode) || firstStringValue(row.name),
      labelNormalizer
    );
    if (rowMedicationKey && rowMedicationKey === medicationKey) {
      return true;
    }

    const rowNameKey = normalizeMedicationLookupKey(firstStringValue(row.name), labelNormalizer);
    return rowNameKey.length > 0 && rowNameKey === medicationKey;
  });

  if (idx < 0) {
    return { error: "Medication inventory batch was not found." as const };
  }

  const row = inventoryRows[idx];
  const currentQty = toNumeric(row.quantityOnHand);
  if (currentQty < payload.quantityValue) {
    return {
      error: `Insufficient stock. Available=${currentQty}, requested=${payload.quantityValue}.` as const,
    };
  }

  const nextQty = currentQty - payload.quantityValue;
  const updatedRow: Record<string, unknown> = {
    ...row,
    quantityOnHand: nextQty,
    updatedAt: new Date().toISOString(),
  };

  const updatedRows = [...inventoryRows];
  updatedRows[idx] = updatedRow;

  return {
    updatedRows,
    updatedRow,
    currentQty,
    nextQty,
  };
};

type DispensePlanPayload = {
  medicationCode: string;
  strength?: string;
  form?: string;
  quantityValue: number;
};

export const buildMedicationDispensePlan = (
  inventoryRows: Record<string, unknown>[],
  payload: DispensePlanPayload,
  labelNormalizer: (value: string) => string
) => {
  const requestedQty = toNumeric(payload.quantityValue);
  if (requestedQty <= 0) {
    return { error: "Requested quantity must be greater than zero." as const };
  }

  const medicationKey = normalizeMedicationLookupKey(payload.medicationCode, labelNormalizer);
  const requestedStrength = firstStringValue(payload.strength);
  const requestedForm = firstStringValue(payload.form);

  const matchingRows = inventoryRows
    .filter((row) => {
      const rowMedicationKey = normalizeMedicationLookupKey(
        firstStringValue(row.medicationCode) || firstStringValue(row.name),
        labelNormalizer
      );
      if (!rowMedicationKey || rowMedicationKey !== medicationKey) {
        return false;
      }

      const rowStrength = firstStringValue(row.strength);
      const rowForm = firstStringValue(row.form) || firstStringValue(row.unit);
      if (requestedStrength && rowStrength && rowStrength !== requestedStrength) {
        return false;
      }
      if (requestedForm && rowForm && rowForm !== requestedForm) {
        return false;
      }

      return toNumeric(row.quantityOnHand) > 0;
    })
    .sort((left, right) => {
      const leftExpiry = new Date(firstStringValue(left.expiryDate) || "9999-12-31").getTime();
      const rightExpiry = new Date(firstStringValue(right.expiryDate) || "9999-12-31").getTime();
      return leftExpiry - rightExpiry;
    });

  if (matchingRows.length === 0) {
    return { error: `No stock batch found for ${payload.medicationCode}.` as const };
  }

  let remainingQty = requestedQty;
  const allocations: Array<{ inventoryId: string; batchId: string; quantityValue: number }> = [];

  for (const row of matchingRows) {
    if (remainingQty <= 0) {
      break;
    }

    const availableQty = toNumeric(row.quantityOnHand);
    if (availableQty <= 0) {
      continue;
    }

    const quantityValue = Math.min(remainingQty, availableQty);
    allocations.push({
      inventoryId: firstStringValue(row.id),
      batchId: firstStringValue(row.batchId) || "UNSPECIFIED",
      quantityValue,
    });
    remainingQty -= quantityValue;
  }

  if (remainingQty > 0) {
    return { error: `Insufficient stock for ${payload.medicationCode}. Remaining qty: ${remainingQty}.` as const };
  }

  return { allocations };
};

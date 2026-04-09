import { useCallback, useState } from 'react';

export interface InventorySnapshotItem {
    id: string;
    openmrsConceptUuid: string;
    genericName: string;
    fullConceptName?: string | null;
    brand?: string;
    form?: string;
    strength?: string;
    unitCost: number;
    purchasePrice?: number;
    sellingPrice?: number;
    isActive: boolean;
    currentStock: number;
    totalValue: number;
    lots?: Array<{
        batchNumber: string;
        expiryDate: string | null;
        receivedQty: number;
        remainingQty: number;
        isBatchActive?: boolean;
        brand?: string;
        form?: string;
        strength?: string;
        purchasePrice?: number;
        sellingPrice?: number;
        note?: string;
    }>;
    lotCount?: number;
}

export interface InventorySummary {
    totalItems: number;
    totalInventoryValue: number;
}

export interface InventorySnapshotResponse {
    data: InventorySnapshotItem[];
    summary: InventorySummary;
}

export interface FormularyConcept {
    uuid: string;
    display: string;
    genericName?: string;
    form?: string;
    strength?: string;
    conceptClass?: string;
}

export interface InventoryFormularyGroup {
    genericName: string;
    concepts: FormularyConcept[];
    conceptUuids: string[];
}

export interface InventoryFormularyPagination {
    totalCount: number;
    limit: number;
    offset: number;
    hasMore: boolean;
}

export interface InventoryFormularyResponse {
    data: InventoryFormularyGroup[];
    pagination: InventoryFormularyPagination;
}

export interface InventoryReceiptPayload {
    itemId?: string;
    openmrsConceptUuid?: string;
    genericName?: string;
    brand?: string;
    form?: string;
    strength?: string;
    unitCost: number;
    purchasePrice?: number;
    sellingPrice?: number;
    quantity: number;
    batchNumber?: string;
    expiryDate?: string;
    note?: string;
}

export interface InventoryAdjustmentPayload {
    itemId: string;
    quantityDelta: number;
    reason: string;
}

export interface InventoryTogglePayload {
    isActive?: boolean;
    reason?: string;
}

export interface InventoryToggleResponse {
    id: string;
    isActive: boolean;
}

export interface InventoryBatchToggleResponse {
    id: string;
    batchNumber: string;
    isActive: boolean;
}

export interface OpenmrsDrugSearchItem {
    uuid: string;
    display: string;
    genericName: string;
}

export interface OpenmrsDrugSearchResponse {
    data: OpenmrsDrugSearchItem[];
    pagination: {
        totalCount: number;
        limit: number;
        offset: number;
        hasMore: boolean;
    };
}

export interface InventoryCatalogCreatePayload {
    openmrsConceptUuid: string;
    genericName: string;
}

export interface InventoryCatalogCreateResponse {
    created: boolean;
    item: InventorySnapshotItem;
}

const EMPTY_SUMMARY: InventorySummary = {
    totalItems: 0,
    totalInventoryValue: 0,
};

const parseApiError = async (response: Response): Promise<string> => {
    try {
        const payload = await response.json();
        if (typeof payload?.error === 'string' && payload.error.trim()) {
            return payload.error.trim();
        }

        if (Array.isArray(payload?.details) && payload.details.length > 0) {
            const details = payload.details
                .map((detail: any) => detail?.message)
                .filter((message: unknown): message is string => typeof message === 'string' && message.trim().length > 0);
            if (details.length > 0) {
                return details.join(', ');
            }
        }
    } catch {
        // Ignore JSON parse failures and fallback to status text.
    }

    return response.statusText || `Request failed (${response.status})`;
};

export const useInventory = () => {
    const [inventoryItems, setInventoryItems] = useState<InventorySnapshotItem[]>([]);
    const [inventorySummary, setInventorySummary] = useState<InventorySummary>(EMPTY_SUMMARY);
    const [formularyGroups, setFormularyGroups] = useState<InventoryFormularyGroup[]>([]);
    const [isLoadingInventory, setIsLoadingInventory] = useState(false);
    const [isLoadingFormulary, setIsLoadingFormulary] = useState(false);
    const [isMutatingInventory, setIsMutatingInventory] = useState(false);
    const [inventoryError, setInventoryError] = useState<string | null>(null);

    const clearInventoryError = useCallback(() => {
        setInventoryError(null);
    }, []);

    const loadInventory = useCallback(async (includeInactive = false) => {
        setIsLoadingInventory(true);
        setInventoryError(null);

        try {
            const query = new URLSearchParams();
            if (includeInactive) {
                query.set('includeInactive', 'true');
            }

            const endpoint = query.toString() ? `/api/inventory?${query.toString()}` : '/api/inventory';
            const response = await fetch(endpoint, {
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            const payload = (await response.json()) as Partial<InventorySnapshotResponse>;
            setInventoryItems(Array.isArray(payload.data) ? payload.data : []);
            setInventorySummary(payload.summary ?? EMPTY_SUMMARY);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to load inventory.';
            setInventoryError(message);
            throw error;
        } finally {
            setIsLoadingInventory(false);
        }
    }, []);

    const loadFormulary = useCallback(async (searchTerm = '') => {
        setIsLoadingFormulary(true);
        setInventoryError(null);

        try {
            const query = new URLSearchParams({
                limit: '500',
            });
            if (searchTerm.trim()) {
                query.set('q', searchTerm.trim());
            }

            const response = await fetch(`/api/inventory/formulary?${query.toString()}`, {
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            const payload = (await response.json()) as Partial<InventoryFormularyResponse>;
            setFormularyGroups(Array.isArray(payload.data) ? payload.data : []);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to load inventory formulary.';
            setInventoryError(message);
            throw error;
        } finally {
            setIsLoadingFormulary(false);
        }
    }, []);

    const createInventoryReceipt = useCallback(async (payload: InventoryReceiptPayload) => {
        setIsMutatingInventory(true);
        setInventoryError(null);

        try {
            const response = await fetch('/api/inventory/receipt', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            return (await response.json()) as InventorySnapshotItem;
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to receive stock.';
            setInventoryError(message);
            throw error;
        } finally {
            setIsMutatingInventory(false);
        }
    }, []);

    const adjustInventoryQuantity = useCallback(async (payload: InventoryAdjustmentPayload) => {
        setIsMutatingInventory(true);
        setInventoryError(null);

        try {
            const response = await fetch('/api/inventory/adjust', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            return (await response.json()) as InventorySnapshotItem;
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to adjust stock quantity.';
            setInventoryError(message);
            throw error;
        } finally {
            setIsMutatingInventory(false);
        }
    }, []);

    const toggleInventoryItem = useCallback(async (itemId: string, payload?: InventoryTogglePayload) => {
        setIsMutatingInventory(true);
        setInventoryError(null);

        try {
            const response = await fetch(`/api/inventory/${itemId}/toggle`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify(payload ?? {}),
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            return (await response.json()) as InventoryToggleResponse;
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to update inventory status.';
            setInventoryError(message);
            throw error;
        } finally {
            setIsMutatingInventory(false);
        }
    }, []);

    const toggleInventoryBatch = useCallback(async (itemId: string, batchNumber: string, payload: { isActive: boolean; reason: string }) => {
        setIsMutatingInventory(true);
        setInventoryError(null);

        try {
            const response = await fetch(`/api/inventory/${encodeURIComponent(itemId)}/batch/${encodeURIComponent(batchNumber)}/toggle`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            return (await response.json()) as InventoryBatchToggleResponse;
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to update inventory batch status.';
            setInventoryError(message);
            throw error;
        } finally {
            setIsMutatingInventory(false);
        }
    }, []);

    const searchOpenmrsDrugConcepts = useCallback(async (query: string, limit = 25) => {
        const trimmedQuery = query.trim();
        if (!trimmedQuery) {
            return [] as OpenmrsDrugSearchItem[];
        }

        setInventoryError(null);

        const params = new URLSearchParams({
            q: trimmedQuery,
            limit: String(limit),
        });

        const response = await fetch(`/api/openmrs/concepts/drugs/search?${params.toString()}`, {
            credentials: 'include',
        });

        if (!response.ok) {
            const message = await parseApiError(response);
            setInventoryError(message);
            throw new Error(message);
        }

        const payload = (await response.json()) as Partial<OpenmrsDrugSearchResponse>;
        return Array.isArray(payload.data) ? payload.data : [];
    }, []);

    const addToInventoryCatalog = useCallback(async (payload: InventoryCatalogCreatePayload) => {
        setIsMutatingInventory(true);
        setInventoryError(null);

        try {
            const response = await fetch('/api/inventory/catalog', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            return (await response.json()) as InventoryCatalogCreateResponse;
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to add item to local formulary.';
            setInventoryError(message);
            throw error;
        } finally {
            setIsMutatingInventory(false);
        }
    }, []);

    return {
        inventoryItems,
        inventorySummary,
        formularyGroups,
        isLoadingInventory,
        isLoadingFormulary,
        isMutatingInventory,
        inventoryError,
        clearInventoryError,
        loadInventory,
        loadFormulary,
        createInventoryReceipt,
        adjustInventoryQuantity,
        toggleInventoryItem,
        toggleInventoryBatch,
        searchOpenmrsDrugConcepts,
        addToInventoryCatalog,
    };
};

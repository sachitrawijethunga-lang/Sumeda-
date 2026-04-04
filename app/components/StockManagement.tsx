import React, { useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Download, Package, PlusCircle, Search, X } from 'lucide-react';
import { Medication } from '../types';
import { useInventory } from '../hooks/useInventory';
import { exportToCSV } from '../utils/exportToCSV';
import { InventoryLogsModal } from './InventoryLogsModal';
import { showAppToast } from '../utils/appToast';

interface StockManagementProps {
    drugStocks?: Medication[];
    setDrugStocks?: (newStocks: Medication[] | ((prev: Medication[]) => Medication[])) => void | Promise<void>;
}

interface ReceiptFormState {
    genericName: string;
    formularyConceptUuid: string;
    brand: string;
    form: string;
    strength: string;
    unitCost: string;
    purchasePrice: string;
    sellingPrice: string;
    quantity: string;
    batchNumber: string;
    expiryDate: string;
    note: string;
}

const INITIAL_RECEIPT_STATE: ReceiptFormState = {
    genericName: '',
    formularyConceptUuid: '',
    brand: '',
    form: '',
    strength: '',
    unitCost: '',
    purchasePrice: '',
    sellingPrice: '',
    quantity: '',
    batchNumber: '',
    expiryDate: '',
    note: '',
};

type ReceiveMode = 'RECEIVE';
type BatchAdjustAction = 'REMOVE' | 'DISABLE' | 'ENABLE';

const inferFormFromDisplay = (display: string) => {
    const normalized = (display || '').toLowerCase();
    const knownForms = ['tablet', 'capsule', 'syrup', 'suspension', 'liquid', 'inhaler', 'injection', 'cream', 'ointment', 'drops'];
    const found = knownForms.find((form) => normalized.includes(form));
    if (!found) {
        return '';
    }

    return found.charAt(0).toUpperCase() + found.slice(1);
};

const inferStrengthFromDisplay = (display: string) => {
    const match = (display || '').match(/(\d+(?:\.\d+)?\s?(?:mg|g|mcg|ml|iu|units?))/i);
    return match ? match[1].replace(/\s+/g, '') : '-';
};

const buildDrugLabel = (genericName: string, strength?: string | null) => {
    const parts = [genericName, strength].map((value) => String(value || '').trim()).filter(Boolean);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
};

const splitDrugLabel = (label: string) => {
    const normalized = (label || '').trim().replace(/\s+/g, ' ');
    const strengthMatch = normalized.match(/\b\d+(?:\.\d+)?\s?(?:mg|g|mcg|ml|iu|units?)\b/i);
    const strength = strengthMatch ? strengthMatch[0].replace(/\s+/g, '') : '';
    const genericName = normalizeLabel(normalized.replace(/\b\d+(?:\.\d+)?\s?(?:mg|g|mcg|ml|iu|units?)\b/i, ''));
    return {
        genericName: genericName || normalized,
        strength,
    };
};

const normalizeLabel = (value: string) => value.trim().replace(/\s+/g, ' ');

const formatCurrency = (value: number) => {
    if (!Number.isFinite(value)) return 'LKR 0.00';
    return `LKR ${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatDateDMY = (value?: string | null) => {
    if (!value) {
        return 'No expiry';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return 'No expiry';
    }

    return date.toLocaleDateString('en-GB');
};

const getStockToneClass = (value: number) => {
    if (!Number.isFinite(value) || value <= 5) {
        return 'text-rose-600';
    }

    if (value <= 20) {
        return 'text-amber-600';
    }

    return 'text-blue-600';
};

const getStockBadgeClass = (value: number) => {
    if (!Number.isFinite(value) || value <= 5) {
        return 'bg-rose-50 text-rose-700 border-rose-200';
    }

    if (value <= 20) {
        return 'bg-amber-50 text-amber-700 border-amber-200';
    }

    return 'bg-slate-50 text-slate-600 border-slate-200';
};

const getExpiryToneClass = (expiryDate: string | null) => {
    if (!expiryDate) {
        return 'text-slate-500';
    }

    const expiryTime = new Date(expiryDate).getTime();
    if (!Number.isFinite(expiryTime)) {
        return 'text-slate-500';
    }

    const daysToExpiry = Math.ceil((expiryTime - Date.now()) / (1000 * 60 * 60 * 24));
    if (daysToExpiry <= 30) {
        return 'text-rose-600';
    }

    if (daysToExpiry <= 90) {
        return 'text-amber-600';
    }

    return 'text-slate-500';
};

const getStockBranchToneClass = (value: number) => {
    if (!Number.isFinite(value) || value <= 0) {
        return 'text-rose-600';
    }

    if (value <= 5) {
        return 'text-amber-600';
    }

    return 'text-slate-700';
};

const formatNumber = (value: number) => {
    if (!Number.isFinite(value)) return '0';
    return value.toLocaleString();
};

type InventoryBranch = {
    id: string;
    inventoryItemId: string;
    openmrsConceptUuid: string;
    genericName: string;
    brand?: string;
    form?: string;
    strength?: string;
    batchNumber: string;
    expiryDate: string | null;
    receivedQty: number;
    remainingQty: number;
    note?: string;
    unitCost: number;
    purchasePrice?: number;
    sellingPrice?: number;
    isActive: boolean;
    isBatchActive: boolean;
    currentStock: number;
    totalValue: number;
};

type InventoryGroup = {
    genericName: string;
    inventoryItemId: string;
    openmrsConceptUuid: string;
    unitCost: number;
    batches: InventoryBranch[];
    currentStock: number;
    totalValue: number;
    isActive: boolean;
    batchCount: number;
    brands: string[];
    forms: string[];
    strengths: string[];
};

const formatInventoryError = (error: unknown, fallback: string) => {
    if (error instanceof Error && error.message.trim()) {
        return error.message;
    }

    return fallback;
};



export const StockManagement: React.FC<StockManagementProps> = ({ drugStocks = [], setDrugStocks }) => {
    const {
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
        toggleInventoryBatch,
    } = useInventory();

    const [filter, setFilter] = useState('');
    const [receiveMode, setReceiveMode] = useState<ReceiveMode>('RECEIVE');
    const [showReceiveModal, setShowReceiveModal] = useState(false);
    const [showLogsModal, setShowLogsModal] = useState(false);
    const [adjustingDrugKey, setAdjustingDrugKey] = useState<string | null>(null);
    const [selectedBatchIds, setSelectedBatchIds] = useState<Set<string>>(() => new Set());
    const [showBatchAdjustModal, setShowBatchAdjustModal] = useState(false);
    const [batchAdjustAction, setBatchAdjustAction] = useState<BatchAdjustAction>('REMOVE');
    const [batchRemoveQty, setBatchRemoveQty] = useState('');
    const [batchAdjustReason, setBatchAdjustReason] = useState('');
    const [includeInactive, setIncludeInactive] = useState(false);
    const [receiptError, setReceiptError] = useState<string | null>(null);
    const [receiptSuccess, setReceiptSuccess] = useState<string | null>(null);
    const [expandedDrugNames, setExpandedDrugNames] = useState<Set<string>>(() => new Set());
    const bannerError = receiptError || inventoryError;
    const [receiptForm, setReceiptForm] = useState<ReceiptFormState>(INITIAL_RECEIPT_STATE);
    useEffect(() => {
        loadInventory(includeInactive).catch(() => {
            // Errors are exposed through hook state.
        });
    }, [includeInactive, loadInventory]);

    useEffect(() => {
        if (!showReceiveModal) {
            return;
        }

        const timer = window.setTimeout(() => {
            loadFormulary(receiptForm.genericName).catch(() => {
                // Errors are surfaced from hook state.
            });
        }, 250);

        return () => {
            window.clearTimeout(timer);
        };
    }, [showReceiveModal, receiptForm.genericName, loadFormulary]);

    const metadataByGeneric = useMemo(() => {
        const map = new Map<string, { brands: Set<string>; forms: Set<string>; strengths: Set<string>; purchasePrices: Set<number>; sellingPrices: Set<number> }>();
        for (const stock of drugStocks) {
            const key = (stock.name || '').trim().toLowerCase();
            if (!key) {
                continue;
            }

            const existing = map.get(key) || {
                brands: new Set<string>(),
                forms: new Set<string>(),
                strengths: new Set<string>(),
                purchasePrices: new Set<number>(),
                sellingPrices: new Set<number>(),
            };
            if (stock.brand?.trim()) {
                existing.brands.add(stock.brand.trim());
            }
            if (stock.form?.trim()) {
                existing.forms.add(stock.form.trim());
            }
            if (stock.strength?.trim()) {
                existing.strengths.add(stock.strength.trim());
            }
            if (Number.isFinite(stock.purchasePrice)) {
                existing.purchasePrices.add(stock.purchasePrice);
            }
            if (Number.isFinite(stock.sellingPrice)) {
                existing.sellingPrices.add(stock.sellingPrice);
            }
            map.set(key, existing);
        }
        return map;
    }, [drugStocks]);

    const conceptGroupedInventory = useMemo(() => {
        const grouped = new Map<string, InventoryGroup>();

        for (const item of inventoryItems) {
            const key = item.genericName.trim().toLowerCase();
            if (!key) {
                continue;
            }

            const lots = item.lots || [];

            const batches: InventoryBranch[] = lots.map((lot, index) => ({
                id: `${item.id}:${lot.batchNumber || 'UNSPECIFIED'}:${lot.expiryDate || 'na'}:${index}`,
                inventoryItemId: item.id,
                openmrsConceptUuid: item.openmrsConceptUuid,
                genericName: item.genericName,
                brand: lot.brand || item.brand,
                form: lot.form || item.form,
                strength: lot.strength || item.strength,
                batchNumber: lot.batchNumber || 'UNSPECIFIED',
                expiryDate: lot.expiryDate,
                receivedQty: lot.receivedQty,
                remainingQty: lot.remainingQty,
                note: lot.note,
                unitCost: item.unitCost,
                purchasePrice: lot.purchasePrice ?? item.purchasePrice ?? item.unitCost,
                sellingPrice: lot.sellingPrice ?? item.sellingPrice ?? item.unitCost,
                isActive: item.isActive,
                isBatchActive: lot.isBatchActive !== false,
                currentStock: lot.remainingQty,
                totalValue: lot.remainingQty * item.unitCost,
            }));

            const visibleBatches = includeInactive ? batches : batches.filter((batch) => batch.isBatchActive);

            const existing = grouped.get(key);
            if (!existing) {
                grouped.set(key, {
                    genericName: item.genericName,
                    inventoryItemId: item.id,
                    openmrsConceptUuid: item.openmrsConceptUuid,
                    unitCost: item.unitCost,
                    batches: visibleBatches,
                    currentStock: visibleBatches.reduce((sum, batch) => sum + batch.currentStock, 0),
                    totalValue: visibleBatches.reduce((sum, batch) => sum + batch.totalValue, 0),
                    isActive: item.isActive,
                    batchCount: visibleBatches.filter((batch) => batch.remainingQty > 0).length,
                    brands: Array.from(new Set(visibleBatches.map((batch) => batch.brand?.trim()).filter(Boolean) as string[])),
                    forms: Array.from(new Set(visibleBatches.map((batch) => batch.form?.trim()).filter(Boolean) as string[])),
                    strengths: Array.from(new Set(visibleBatches.map((batch) => batch.strength?.trim()).filter(Boolean) as string[])),
                });
                continue;
            }

            existing.batches.push(...visibleBatches);
            existing.currentStock += visibleBatches.reduce((sum, batch) => sum + batch.currentStock, 0);
            existing.totalValue += visibleBatches.reduce((sum, batch) => sum + batch.totalValue, 0);
            existing.isActive = existing.isActive || item.isActive;
            if (!existing.openmrsConceptUuid || item.isActive) {
                existing.openmrsConceptUuid = item.openmrsConceptUuid;
            }
            if (item.unitCost > 0) {
                existing.unitCost = item.unitCost;
            }
            existing.batchCount += visibleBatches.filter((batch) => batch.remainingQty > 0).length;
            if (!existing.inventoryItemId || item.isActive) {
                existing.inventoryItemId = item.id;
            }
            if (item.brand?.trim()) {
                existing.brands = Array.from(new Set([...existing.brands, item.brand.trim()]));
            }
            if (item.form?.trim()) {
                existing.forms = Array.from(new Set([...existing.forms, item.form.trim()]));
            }
            if (item.strength?.trim()) {
                existing.strengths = Array.from(new Set([...existing.strengths, item.strength.trim()]));
            }
        }

        return Array.from(grouped.values())
            .map((group) => ({
                ...group,
                batches: group.batches.sort((left, right) => {
                    const leftExpiry = left.expiryDate ? new Date(left.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
                    const rightExpiry = right.expiryDate ? new Date(right.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
                    if (leftExpiry !== rightExpiry) {
                        return leftExpiry - rightExpiry;
                    }

                    if (left.batchNumber !== right.batchNumber) {
                        return left.batchNumber.localeCompare(right.batchNumber);
                    }

                    return left.id.localeCompare(right.id);
                }),
            }))
            .sort((left, right) => left.genericName.localeCompare(right.genericName));
    }, [inventoryItems, includeInactive]);

    const filteredInventory = useMemo(() => {
        const needle = filter.trim().toLowerCase();
        if (!needle) {
            return conceptGroupedInventory;
        }

        return conceptGroupedInventory.filter((group) => {
            const genericMatch = group.genericName.toLowerCase().includes(needle);
            const metadata = metadataByGeneric.get(group.genericName.toLowerCase());
            const brandMatch = Array.from(metadata?.brands || []).some((brand) => brand.toLowerCase().includes(needle));
            const formMatch = Array.from(metadata?.forms || []).some((form) => form.toLowerCase().includes(needle));
            const strengthMatch = Array.from(metadata?.strengths || []).some((strength) => strength.toLowerCase().includes(needle));
            const batchMatch = group.batches.some((batch) => (
                batch.genericName.toLowerCase().includes(needle) ||
                batch.openmrsConceptUuid.toLowerCase().includes(needle) ||
                (batch.batchNumber || '').toLowerCase().includes(needle) ||
                (batch.brand || '').toLowerCase().includes(needle) ||
                (batch.form || '').toLowerCase().includes(needle) ||
                (batch.strength || '').toLowerCase().includes(needle) ||
                (batch.note || '').toLowerCase().includes(needle)
            ));
            return genericMatch || brandMatch || formMatch || strengthMatch || batchMatch;
        });
    }, [filter, conceptGroupedInventory, metadataByGeneric]);

    const totalActiveInventoryValue = useMemo(() => {
        return conceptGroupedInventory
            .filter((item) => item.isActive)
            .reduce((sum, item) => sum + item.totalValue, 0);
    }, [conceptGroupedInventory]);

    const activeItemsCount = useMemo(() => {
        return conceptGroupedInventory.filter((item) => item.isActive).length;
    }, [conceptGroupedInventory]);

    useEffect(() => {
        if (conceptGroupedInventory.length === 0) {
            setExpandedDrugNames(new Set());
            return;
        }

        setExpandedDrugNames((prev) => {
            if (prev.size > 0) {
                return prev;
            }

            return new Set(conceptGroupedInventory.map((item) => item.genericName.trim().toLowerCase()));
        });
    }, [conceptGroupedInventory]);

    const toggleExpandedDrug = (drugName: string) => {
        setExpandedDrugNames((prev) => {
            const key = drugName.trim().toLowerCase();
            const next = new Set(prev);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }
            return next;
        });
    };

    const closeBatchAdjustModal = () => {
        setShowBatchAdjustModal(false);
        setBatchAdjustAction('REMOVE');
        setBatchRemoveQty('');
        setBatchAdjustReason('');
    };

    const beginAdjustForDrug = (genericName: string) => {
        const key = genericName.trim().toLowerCase();
        setAdjustingDrugKey(key);
        setSelectedBatchIds(new Set());
        setReceiptError(null);
        setReceiptSuccess(null);
    };

    const cancelAdjustForDrug = () => {
        setAdjustingDrugKey(null);
        setSelectedBatchIds(new Set());
    };

    const toggleBatchSelection = (batchId: string) => {
        setSelectedBatchIds((prev) => {
            const next = new Set(prev);
            if (next.has(batchId)) {
                next.delete(batchId);
            } else {
                next.add(batchId);
            }
            return next;
        });
    };

    const openBatchAdjustModal = () => {
        if (!adjustingDrugKey) {
            return;
        }

        if (selectedBatchIds.size === 0) {
            setReceiptError('Select at least one batch before applying adjustment.');
            return;
        }

        setBatchAdjustAction('REMOVE');
        setBatchRemoveQty('');
        setBatchAdjustReason('');
        setShowBatchAdjustModal(true);
    };

    const localReceiveOptions = useMemo(() => {
        const uniqueByLabel = new Map<string, (typeof inventoryItems)[number]>();

        for (const item of inventoryItems) {
            if (!item.isActive) {
                continue;
            }

            const key = buildDrugLabel(item.genericName, item.strength).trim().toLowerCase();
            if (!key || uniqueByLabel.has(key)) {
                continue;
            }

            uniqueByLabel.set(key, item);
        }

        return Array.from(uniqueByLabel.values()).sort((left, right) => {
            const leftLabel = buildDrugLabel(left.genericName, left.strength);
            const rightLabel = buildDrugLabel(right.genericName, right.strength);
            return leftLabel.localeCompare(rightLabel);
        });
    }, [inventoryItems]);

    const formularyNameOptions = useMemo(() => {
        const labels = [
            ...localReceiveOptions.map((item) => buildDrugLabel(item.genericName, item.strength)),
            ...formularyGroups.flatMap((group) =>
                group.concepts.map((concept) => buildDrugLabel(concept.display || concept.genericName || group.genericName, concept.strength))
            ),
        ];

        return Array.from(new Set(labels.map((label) => label.trim()).filter(Boolean))).sort((left, right) => left.localeCompare(right));
    }, [localReceiveOptions, formularyGroups]);

    const selectedFormularyGroup = useMemo(() => {
        const genericName = receiptForm.genericName.trim().toLowerCase();
        if (!genericName) {
            return null;
        }

        return formularyGroups.find((group) => group.genericName.toLowerCase() === genericName) || null;
    }, [formularyGroups, receiptForm.genericName]);

    const selectedFormularyConcept = useMemo(() => {
        if (!selectedFormularyGroup || selectedFormularyGroup.concepts.length === 0) {
            return null;
        }

        if (receiptForm.formularyConceptUuid) {
            return (
                selectedFormularyGroup.concepts.find((concept) => concept.uuid === receiptForm.formularyConceptUuid) ||
                selectedFormularyGroup.concepts[0]
            );
        }

        return selectedFormularyGroup.concepts[0];
    }, [receiptForm.formularyConceptUuid, selectedFormularyGroup]);

    const selectedLocalItem = useMemo(() => {
        const selectedLabel = buildDrugLabel(receiptForm.genericName, receiptForm.strength).trim().toLowerCase();
        const selectedGeneric = receiptForm.genericName.trim().toLowerCase();

        return (
            localReceiveOptions.find(
                (item) => buildDrugLabel(item.genericName, item.strength).trim().toLowerCase() === selectedLabel || item.genericName.trim().toLowerCase() === selectedGeneric
            ) || null
        );
    }, [localReceiveOptions, receiptForm.genericName, receiptForm.strength]);

    const closeReceiveModal = () => {
        setShowReceiveModal(false);
        setReceiveMode('RECEIVE');
        setReceiptError(null);
        setReceiptSuccess(null);
        setReceiptForm(INITIAL_RECEIPT_STATE);
        clearInventoryError();
    };

    const openReceiveModal = (item?: {
        id: string;
        genericName: string;
        unitCost: number;
        openmrsConceptUuid: string;
        prefill?: {
            brand?: string;
            form?: string;
            strength?: string;
            purchasePrice?: number;
            sellingPrice?: number;
        };
    }) => {
        setShowReceiveModal(true);
        setReceiveMode('RECEIVE');
        setReceiptError(null);
        setReceiptSuccess(null);
        if (item) {
            const metadata = metadataByGeneric.get(item.genericName.toLowerCase());
            const defaultBrand = item.prefill?.brand || Array.from(metadata?.brands || [])[0] || '';
            const defaultForm = item.prefill?.form || Array.from(metadata?.forms || [])[0] || '';
            const defaultStrength = item.prefill?.strength || Array.from(metadata?.strengths || [])[0] || '';
            const defaultPurchasePrice = item.prefill?.purchasePrice !== undefined ? item.prefill.purchasePrice : Array.from(metadata?.purchasePrices || [])[0];
            const defaultSellingPrice = item.prefill?.sellingPrice !== undefined ? item.prefill.sellingPrice : Array.from(metadata?.sellingPrices || [])[0];
            const safeParsePrice = (price: unknown, fallback: number) => {
                if (typeof price === 'number' && Number.isFinite(price)) {
                    return String(price);
                }
                return fallback > 0 ? String(fallback) : '';
            };
            setReceiptForm({
                ...INITIAL_RECEIPT_STATE,
                genericName: item.genericName,
                formularyConceptUuid: item.openmrsConceptUuid,
                strength: defaultStrength,
                unitCost: item.unitCost > 0 ? String(item.unitCost) : '',
                purchasePrice: safeParsePrice(defaultPurchasePrice, item.unitCost),
                sellingPrice: safeParsePrice(defaultSellingPrice, item.unitCost),
                brand: defaultBrand,
                form: defaultForm,
            });
        } else {
            setReceiptForm(INITIAL_RECEIPT_STATE);
        }

        loadFormulary(item?.genericName || '').catch(() => {
            // Errors are surfaced from hook state.
        });
        clearInventoryError();
    };

    const submitReceipt = async () => {
        setReceiptError(null);
        setReceiptSuccess(null);

        const parsedLabel = splitDrugLabel(buildDrugLabel(receiptForm.genericName, receiptForm.strength));
        const genericName = parsedLabel.genericName.trim();
        const strength = (receiptForm.strength.trim() || parsedLabel.strength).trim();
        const brand = receiptForm.brand.trim();
        const form = (receiptForm.form.trim() || inferFormFromDisplay(selectedFormularyConcept?.display || '')).trim();
        const batchNumber = receiptForm.batchNumber.trim();
        const note = receiptForm.note.trim();
        const purchasePrice = Number(receiptForm.purchasePrice || receiptForm.unitCost);
        const sellingPrice = Number(receiptForm.sellingPrice || receiptForm.purchasePrice || receiptForm.unitCost);
        const unitCost = purchasePrice;
        const quantity = Number(receiptForm.quantity);
        const selectedConceptUuid = selectedFormularyConcept?.uuid || receiptForm.formularyConceptUuid.trim();

        if (!genericName) {
            setReceiptError('Drug name is required. Select an approved local formulary item.');
            return;
        }

        if (!strength) {
            setReceiptError('Drug strength or dose is required.');
            return;
        }

        if (!selectedLocalItem && !selectedConceptUuid) {
            setReceiptError('Please choose a valid approved formulary concept for this drug.');
            return;
        }

        const resolvedOpenmrsConceptUuid = selectedConceptUuid || selectedLocalItem?.openmrsConceptUuid;
        if (!resolvedOpenmrsConceptUuid) {
            setReceiptError('Please choose a valid approved formulary concept for this drug.');
            return;
        }

        if (!brand) {
            setReceiptError('Brand name is required so inventory list and MedicationInventory resource are explicit.');
            return;
        }

        if (!form) {
            setReceiptError('Form is required (for example Tablet, Capsule, Syrup).');
            return;
        }

        if (!Number.isFinite(purchasePrice) || purchasePrice <= 0) {
            setReceiptError('Buy price must be a positive number.');
            return;
        }

        if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
            setReceiptError('Sell price must be a positive number.');
            return;
        }

        if (!Number.isFinite(quantity) || quantity <= 0) {
            setReceiptError('Quantity must be a positive number.');
            return;
        }

        if (!batchNumber) {
            setReceiptError('Batch number is required.');
            return;
        }

        if (!receiptForm.expiryDate) {
            setReceiptError('Expiry date is required.');
            return;
        }

        const selectedExpiry = new Date(receiptForm.expiryDate);
        if (Number.isNaN(selectedExpiry.getTime())) {
            setReceiptError('Expiry date must be valid.');
            return;
        }

        if (selectedExpiry <= new Date()) {
            setReceiptError('Expiry date must be in the future.');
            return;
        }

        try {
            await createInventoryReceipt({
                itemId: selectedLocalItem?.id,
                openmrsConceptUuid: resolvedOpenmrsConceptUuid,
                genericName,
                brand,
                form,
                strength,
                unitCost,
                purchasePrice,
                sellingPrice,
                quantity,
                batchNumber,
                expiryDate: receiptForm.expiryDate,
                note: note || undefined,
            });

            if (setDrugStocks) {
                await setDrugStocks((prev) => [
                    ...prev,
                    {
                        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
                        name: genericName,
                        brand,
                        form,
                        strength,
                        stockQuantity: quantity,
                        purchasePrice,
                        sellingPrice,
                        expiryDate: receiptForm.expiryDate,
                        batchId: batchNumber,
                        active: true,
                        stockActionHint: 'BATCH_ADD',
                        stockReason: note || 'Receive stock with explicit brand metadata',
                    },
                ]);
            }

            await loadInventory(includeInactive);
            setReceiptSuccess('Stock received successfully.');
            setReceiptForm(INITIAL_RECEIPT_STATE);
            setShowReceiveModal(false);
            showAppToast({
                message: 'Stock received successfully.',
                type: 'success',
            });
        } catch (error) {
            const message = formatInventoryError(error, 'Failed to receive stock.');
            setReceiptError(message);
            showAppToast({ message, type: 'error' });
        }
    };

    const submitBatchAdjust = async () => {
        if (!adjustingDrugKey) {
            return;
        }

        const reason = batchAdjustReason.trim();
        if (!reason) {
            setReceiptError('A reason is required for inventory governance actions.');
            return;
        }

        const selectedGroups = filteredInventory.filter((group) => group.genericName.trim().toLowerCase() === adjustingDrugKey);
        const selectedBatches = selectedGroups
            .flatMap((group) => group.batches)
            .filter((batch) => selectedBatchIds.has(batch.id));

        if (selectedBatches.length === 0) {
            setReceiptError('Select at least one batch to continue.');
            return;
        }

        const removeQty = Number(batchRemoveQty);
        if (batchAdjustAction === 'REMOVE') {
            if (!Number.isFinite(removeQty) || removeQty <= 0) {
                setReceiptError('Enter a valid quantity to remove.');
                return;
            }
        }

        try {
            let targetBatches = selectedBatches;
            if (batchAdjustAction === 'DISABLE') {
                targetBatches = selectedBatches.filter((batch) => batch.isBatchActive);
                if (targetBatches.length === 0) {
                    setReceiptSuccess('Selected batches are already disabled.');
                    closeBatchAdjustModal();
                    return;
                }
            }
            if (batchAdjustAction === 'ENABLE') {
                targetBatches = selectedBatches.filter((batch) => !batch.isBatchActive);
                if (targetBatches.length === 0) {
                    setReceiptSuccess('Selected batches are already enabled.');
                    closeBatchAdjustModal();
                    return;
                }
            }

            for (const batch of targetBatches) {
                if (batchAdjustAction === 'DISABLE' || batchAdjustAction === 'ENABLE') {
                    await toggleInventoryBatch(batch.inventoryItemId, batch.batchNumber, {
                        isActive: batchAdjustAction === 'ENABLE',
                        reason,
                    });
                } else {
                    if (removeQty > Number(batch.remainingQty)) {
                        throw new Error(`Remove quantity exceeds available units for batch ${batch.batchNumber}.`);
                    }

                    await adjustInventoryQuantity({
                        itemId: batch.inventoryItemId,
                        quantityDelta: -Math.abs(removeQty),
                        reason: `Batch remove | ${batch.batchNumber} | ${reason}`,
                    });
                }
            }

            await loadInventory(includeInactive);
            const actionLabel = batchAdjustAction === 'DISABLE' ? 'disabled' : batchAdjustAction === 'ENABLE' ? 'enabled' : 'removed';
            const changedCount = targetBatches.length;
            setReceiptSuccess(`${changedCount} batch${changedCount === 1 ? '' : 'es'} ${actionLabel} successfully.`);
            closeBatchAdjustModal();
            cancelAdjustForDrug();
            showAppToast({
                message: `${changedCount} batch${changedCount === 1 ? '' : 'es'} ${actionLabel} successfully.`,
                type: 'success',
            });
        } catch (error) {
            const message = formatInventoryError(error, 'Failed to apply batch adjustment.');
            setReceiptError(message);
            showAppToast({ message, type: 'error' });
        }
    };

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-black text-slate-800 tracking-tight uppercase tracking-widest flex items-center">
                        <Package className="text-teal-600" size={28} />
                        Inventory Management
                    </h2>
                    <p className="text-slate-500 font-medium">
                        Enterprise pharmacy stock linked to OpenMRS formulary concepts.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() => openReceiveModal()}
                    className="bg-slate-900 text-white px-6 py-3 rounded-2xl font-black flex items-center hover:bg-black transition-all shadow-xl active:scale-95"
                >
                    <PlusCircle size={18} /> Receive Stock
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2 bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
                    <div className="text-[11px] font-black uppercase tracking-widest text-slate-500">Total Inventory Value (Active)</div>
                    <div className="mt-2 text-3xl font-black text-emerald-700">{formatCurrency(totalActiveInventoryValue)}</div>
                    <div className="mt-2 text-xs font-semibold text-slate-500">
                        Computed from quantity * buy price across active inventory items.
                    </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
                    <div className="text-[11px] font-black uppercase tracking-widest text-slate-500">Active SKUs</div>
                    <div className="mt-2 text-3xl font-black text-slate-800">{formatNumber(activeItemsCount)}</div>
                    <div className="mt-2 text-xs font-semibold text-slate-500">
                        Snapshot value: {formatCurrency(inventorySummary.totalInventoryValue)}
                    </div>
                </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-4 md:p-5 shadow-sm">
                <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
                    <div className="relative w-full md:max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                        <input
                            className="w-full border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 outline-none focus:ring-4 focus:ring-teal-50"
                            placeholder="Search by generic name or concept UUID"
                            value={filter}
                            onChange={(event) => setFilter(event.target.value)}
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-4 md:gap-6">
                        <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600">
                            <input
                                type="checkbox"
                                checked={includeInactive}
                                onChange={(event) => setIncludeInactive(event.target.checked)}
                                className="h-4 w-4"
                            />
                            Show inactive items
                        </label>
                        <button
                            type="button"
                            onClick={() => {
                                const rows = filteredInventory.map((item) => ({
                                    genericName: item.genericName,
                                    openmrsConceptUuid: item.openmrsConceptUuid,
                                    brands: Array.from(metadataByGeneric.get(item.genericName.toLowerCase())?.brands || []).join(', '),
                                    forms: Array.from(metadataByGeneric.get(item.genericName.toLowerCase())?.forms || []).join(', '),
                                    currentStock: item.currentStock,
                                    unitCost: item.unitCost,
                                    totalValue: item.totalValue,
                                    batchCount: item.batchCount || 0,
                                    batches: item.batches
                                        .map((batch) => `${batch.batchNumber} (${batch.remainingQty}/${batch.receivedQty})`)
                                        .join('; '),
                                    status: item.isActive ? 'Active' : 'Disabled',
                                }));

                                if (rows.length === 0) {
                                    setReceiptError('No inventory rows available for export with the current filters.');
                                    return;
                                }

                                const exported = exportToCSV(rows, `inventory_snapshot_${new Date().toISOString().slice(0, 10)}.csv`);
                                if (!exported) {
                                    setReceiptError('CSV export failed. Please retry or check browser download settings.');
                                    return;
                                }

                                setReceiptSuccess(`Exported ${rows.length} inventory row${rows.length === 1 ? '' : 's'} to CSV.`);
                            }}
                            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-700 hover:bg-slate-50 transition-all"
                        >
                            <Download size={14} /> Export CSV
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowLogsModal(true)}
                            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-700 hover:bg-slate-50 transition-all"
                        >
                            <Activity size={14} /> View Logs
                        </button>
                    </div>
                </div>
            </div>

            {(bannerError || receiptSuccess) && (
                <div className="space-y-2">
                    {bannerError && (
                        <div className="bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2">
                            <AlertCircle size={16} /> {bannerError}
                        </div>
                    )}
                    {receiptSuccess && (
                        <div className="bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2">
                            <CheckCircle2 size={16} /> {receiptSuccess}
                        </div>
                    )}
                </div>
            )}

            {isLoadingInventory && (
                <div className="rounded-[28px] border border-slate-200 bg-white px-6 py-10 text-center text-slate-500 font-semibold shadow-sm">
                    Loading inventory...
                </div>
            )}

            {!isLoadingInventory && filteredInventory.length === 0 && (
                <div className="rounded-[28px] border border-slate-200 bg-white px-6 py-10 text-center text-slate-500 font-semibold shadow-sm">
                    No inventory items found.
                </div>
            )}

            {!isLoadingInventory && filteredInventory.length > 0 && (
                <div className="space-y-2">
                    {filteredInventory.map((item) => {
                        const nextExpiry = item.batches
                            .map((batch) => batch.expiryDate)
                            .filter((expiry): expiry is string => Boolean(expiry))
                            .sort((left, right) => new Date(left).getTime() - new Date(right).getTime())[0] || null;
                        const isExpanded = expandedDrugNames.has(item.genericName.trim().toLowerCase());

                        return (
                            <div key={item.genericName} className="border-b border-slate-100 bg-white transition-colors hover:bg-slate-50/40">
                                <div className="px-4 md:px-6 py-4">
                                    <div className="grid lg:grid-cols-[minmax(0,1fr)_120px] lg:items-center">

                                        <div className="flex items-center gap-3 min-w-0 w-full">
                                            <button
                                                type="button"
                                                onClick={() => toggleExpandedDrug(item.genericName)}
                                                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100"
                                                aria-label={isExpanded ? `Collapse ${item.genericName}` : `Expand ${item.genericName}`}
                                            >
                                                {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                            </button>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-col sm:flex-row gap-2 sm:gap-6 items-center justify-start py-4">
                                                    <span className="text-[15px] font-black text-slate-900 truncate">{item.genericName}</span>
                                                    <span className="rounded-full bg-teal-50 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-teal-700">{item.batchCount} BATCHES | {formatNumber(item.currentStock)} units</span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Adjust button outside table, right side */}
                                        <div className="flex-1 flex justify-end items-center gap-2">
                                            {adjustingDrugKey === item.genericName.trim().toLowerCase() ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled={isMutatingInventory}
                                                        onClick={() => {
                                                            openBatchAdjustModal();
                                                        }}
                                                        className={`inline-flex items-center rounded-full px-8 py-2 text-[12px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 hover:bg-amber-200 transition-all active:scale-95 whitespace-nowrap ${isMutatingInventory ? 'cursor-not-allowed opacity-60' : ''}`}
                                                    >
                                                        APPLY ADJUST
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={cancelAdjustForDrug}
                                                        className="inline-flex items-center rounded-full px-5 py-2 text-[12px] font-black uppercase tracking-wider bg-slate-100 text-slate-700 hover:bg-slate-200 transition-all active:scale-95"
                                                    >
                                                        Cancel
                                                    </button>
                                                </>
                                            ) : (
                                                <button
                                                    type="button"
                                                    disabled={isMutatingInventory}
                                                    onClick={() => {
                                                        beginAdjustForDrug(item.genericName);
                                                    }}
                                                    className={`inline-flex items-center rounded-full px-5 py-2 text-[12px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 hover:bg-amber-100 transition-all active:scale-95 ${isMutatingInventory ? 'cursor-not-allowed opacity-60' : ''}`}
                                                >
                                                    Adjust
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {isExpanded && (
                                    <div className="px-4 md:px-6 pb-4">
                                        <div className="rounded-2xl border border-slate-200 overflow-hidden">
                                            {item.batches.length > 0 && (
                                                <div className="w-full overflow-x-auto border-b border-slate-200 bg-slate-50">
                                                    <div className="min-w-[980px] w-full grid grid-cols-[36px_minmax(140px,1.2fr)_minmax(140px,1fr)_minmax(190px,1.3fr)_minmax(190px,1.3fr)_minmax(120px,0.9fr)_minmax(110px,0.8fr)_minmax(130px,0.9fr)] gap-3 items-center px-4 py-2 text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">
                                                        {adjustingDrugKey === item.genericName.trim().toLowerCase() ? (
                                                            <div className="text-center">Select</div>
                                                        ) : <div />}
                                                        <div className="text-center">Batch</div>
                                                        <div className="text-center">Brand</div>
                                                        <div className="text-center">Strength / Form</div>
                                                        <div className="text-center">Buy / Sell</div>
                                                        <div className="text-center">Expiry</div>
                                                        <div className="text-center">Units</div>
                                                        <div className="text-center">Actions</div>
                                                    </div>
                                                </div>
                                            )}
                                            {item.batches.length === 0 ? (
                                                <div className="px-4 py-5 bg-slate-50 text-[12px] font-semibold text-slate-500">
                                                    No batch receipts yet. This approved formulary item is visible with zero stock.
                                                </div>
                                            ) : item.batches.map((batch) => (
                                                <div key={batch.id} className="w-full border-b border-slate-100 last:border-b-0 bg-white px-4 py-4 overflow-x-auto transition-colors hover:bg-teal-50/30">
                                                    <div className="min-w-[980px] w-full grid grid-cols-[36px_minmax(140px,1.2fr)_minmax(140px,1fr)_minmax(190px,1.3fr)_minmax(190px,1.3fr)_minmax(120px,0.9fr)_minmax(110px,0.8fr)_minmax(130px,0.9fr)] gap-3 items-center text-center">
                                                        <div className="flex items-center justify-center">
                                                            {adjustingDrugKey === item.genericName.trim().toLowerCase() ? (
                                                                <input
                                                                    type="checkbox"
                                                                    checked={selectedBatchIds.has(batch.id)}
                                                                    onChange={() => toggleBatchSelection(batch.id)}
                                                                    className="h-4 w-4"
                                                                />
                                                            ) : <span className="h-4 w-4" />}
                                                        </div>
                                                        <div>
                                                            <div className="mt-1 text-[11px] font-black uppercase tracking-[0.16em] text-slate-700 break-all">{batch.batchNumber}</div>
                                                        </div>
                                                        <div>
                                                            <div className="mt-1 text-[11px] font-black uppercase tracking-[0.16em] text-slate-700">{batch.brand || '—'}</div>
                                                        </div>
                                                        <div>
                                                            <div className="mt-1 text-[11px] font-black uppercase tracking-[0.16em] text-slate-700">{[batch.strength, batch.form].filter(Boolean).join(' • ') || '—'}</div>
                                                        </div>
                                                        <div>
                                                            <div className="mt-1 text-[11px] font-black uppercase tracking-[0.14em] text-slate-700 leading-tight">BUY: {formatCurrency(batch.purchasePrice ?? item.unitCost)}<br />SELL: {formatCurrency(batch.sellingPrice ?? item.unitCost)}</div>
                                                        </div>
                                                        <div>
                                                            <div className={`mt-1 text-[11px] font-black ${getExpiryToneClass(batch.expiryDate)}`}>{formatDateDMY(batch.expiryDate)}</div>
                                                        </div>
                                                        <div>
                                                            <div className={`text-sm font-black ${getStockBranchToneClass(batch.remainingQty)}`}>{formatNumber(batch.remainingQty)} units</div>
                                                        </div>
                                                        <div className="flex flex-col items-center justify-center gap-2">
                                                            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[9px] font-black uppercase tracking-wider ${batch.isBatchActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}> 
                                                                {batch.isBatchActive ? 'Enabled' : 'Disabled'}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {showLogsModal && <InventoryLogsModal onClose={() => setShowLogsModal(false)} />}

            {showReceiveModal && (
                <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
                    <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
                        <div className="px-8 pt-8 pb-4 border-b border-slate-100 flex items-start justify-between gap-4">
                            <div>
                                <h3 className="text-xl font-black text-slate-800 uppercase tracking-widest flex items-center">
                                    <PlusCircle size={20} className="text-teal-600" /> Receive Stock
                                </h3>
                                <p className="mt-2 text-xs font-semibold text-slate-500">Batch numbers are required so each receipt remains visible as its own lot.</p>
                            </div>
                            <button type="button" onClick={closeReceiveModal} className="p-2 rounded-full bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition-all">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto px-8 py-6 space-y-5">
                            {(receiptError || receiptSuccess) && (
                                <div className="space-y-2 sticky top-0 z-10 bg-white pb-2">
                                    {receiptError && (
                                        <div role="alert" className="bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center">
                                            <AlertCircle size={16} /> {receiptError}
                                        </div>
                                    )}
                                    {receiptSuccess && (
                                        <div role="status" className="bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center">
                                            <CheckCircle2 size={16} /> {receiptSuccess}
                                        </div>
                                    )}
                                </div>
                            )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="md:col-span-2 space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">
                                    Drug Name (Local Pharmacy Formulary)
                                </label>
                                <input
                                    list="inventory-local-pharmacy-options"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.genericName || ''}
                                    onChange={(event) => {
                                        const val = event.target.value;
                                        const isFromList = formularyNameOptions.includes(val);
                                        if (isFromList) {
                                            const parsed = splitDrugLabel(val);
                                            const matchedLocal = localReceiveOptions.find((opt) => buildDrugLabel(opt.genericName, opt.strength).trim().toLowerCase() === val.trim().toLowerCase());
                                            setReceiptForm((prev) => ({
                                                ...prev,
                                                genericName: parsed.genericName,
                                                strength: parsed.strength || prev.strength,
                                                formularyConceptUuid: matchedLocal?.openmrsConceptUuid || '',
                                                brand: matchedLocal?.brand || prev.brand,
                                                form: matchedLocal?.form || prev.form,
                                                purchasePrice: matchedLocal && Number.isFinite(matchedLocal.purchasePrice) ? String(matchedLocal.purchasePrice) : prev.purchasePrice,
                                                sellingPrice: matchedLocal && Number.isFinite(matchedLocal.sellingPrice) ? String(matchedLocal.sellingPrice) : prev.sellingPrice,
                                                unitCost: matchedLocal && Number.isFinite(matchedLocal.purchasePrice) ? String(matchedLocal.purchasePrice) : prev.unitCost,
                                            }));
                                        } else {
                                            setReceiptForm((prev) => ({
                                                ...prev,
                                                genericName: val,
                                                formularyConceptUuid: '',
                                            }));
                                        }
                                        setReceiptError(null);
                                        setReceiptSuccess(null);
                                    }}
                                    onBlur={(event) => {
                                        const parsed = splitDrugLabel(event.target.value);
                                        if (parsed.strength && parsed.genericName !== receiptForm.genericName) {
                                            setReceiptForm((prev) => ({
                                                ...prev,
                                                genericName: parsed.genericName,
                                                strength: parsed.strength,
                                            }));
                                        }
                                    }}
                                    placeholder={isLoadingFormulary ? 'Loading approved local drugs...' : 'Type to search approved local drugs'}
                                />
                                <datalist id="inventory-local-pharmacy-options">
                                    {formularyNameOptions.map((label) => (
                                        <option key={label} value={label} />
                                    ))}
                                </datalist>
                                <div className="text-[11px] text-slate-500">Type a combined label such as Amoxicillin 500mg, then the generic name and dose are split automatically.</div>
                            </div>

                            {selectedFormularyGroup && selectedFormularyGroup.concepts.length > 0 && (
                                <div className="md:col-span-2 space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Formulation (OpenMRS Concept)</label>
                                    <select
                                        className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                        value={selectedFormularyConcept?.uuid || ''}
                                        onChange={(event) => {
                                            const selectedUuid = event.target.value;
                                            const concept = selectedFormularyGroup.concepts.find((item) => item.uuid === selectedUuid);
                                            const parsed = splitDrugLabel(concept?.display || '');
                                            setReceiptForm((prev) => ({
                                                ...prev,
                                                formularyConceptUuid: selectedUuid,
                                                genericName: parsed.genericName || prev.genericName,
                                                strength: parsed.strength || prev.strength,
                                                form: prev.form || inferFormFromDisplay(concept?.display || ''),
                                            }));
                                        }}
                                    >
                                        {selectedFormularyGroup.concepts.map((concept) => {
                                            const inferredForm = inferFormFromDisplay(concept.display || '');
                                            const label = buildDrugLabel(concept.genericName || concept.display || '', concept.strength || splitDrugLabel(concept.display || '').strength);
                                            return (
                                                <option key={concept.uuid} value={concept.uuid}>
                                                    {label}{inferredForm ? ` (${inferredForm})` : ''}
                                                </option>
                                            );
                                        })}
                                    </select>
                                    <div className="text-[11px] text-slate-500">The selected concept keeps the generic name, dose, and formulation separate.</div>
                                </div>
                            )}

                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Dose / Strength</label>
                                <input
                                    type="text"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.strength}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, strength: event.target.value }))}
                                    placeholder="500mg"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Brand Name</label>
                                <input
                                    type="text"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.brand}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, brand: event.target.value }))}
                                    placeholder="e.g. Panadol"
                                />
                            </div>

                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Form</label>
                                    <div className="flex items-center gap-1 text-[11px] text-slate-500">
                                        {['Tablet', 'Capsule', 'Syrup'].map((formOption, idx) => (
                                            <React.Fragment key={formOption}>
                                                {idx > 0 && <span>/</span>}
                                                <button
                                                    type="button"
                                                    onClick={() => setReceiptForm((prev) => ({ ...prev, form: formOption }))}
                                                    className="font-semibold text-slate-600 hover:text-teal-700 underline underline-offset-2"
                                                >
                                                    {formOption}
                                                </button>
                                            </React.Fragment>
                                        ))}
                                    </div>
                                </div>
                                <input
                                    type="text"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.form}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, form: event.target.value }))}
                                    placeholder="Tablet / Capsule / Syrup"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Buy Price (LKR)</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.purchasePrice}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, purchasePrice: event.target.value, unitCost: event.target.value }))}
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Sell Price (LKR)</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.sellingPrice}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, sellingPrice: event.target.value }))}
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Quantity</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.quantity}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, quantity: event.target.value }))}
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Batch Number</label>
                                <input
                                    type="text"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.batchNumber}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, batchNumber: event.target.value }))}
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Expiry Date</label>
                                <input
                                    type="date"
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.expiryDate}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, expiryDate: event.target.value }))}
                                />
                            </div>

                            <div className="md:col-span-2 space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Note (Optional)</label>
                                <textarea
                                    rows={3}
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={receiptForm.note}
                                    onChange={(event) => setReceiptForm((prev) => ({ ...prev, note: event.target.value }))}
                                />
                            </div>
                        </div>

                        <div className="mt-6 flex gap-3">
                            <button
                                type="button"
                                onClick={closeReceiveModal}
                                className="flex-1 py-3 rounded-xl font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={submitReceipt}
                                disabled={isMutatingInventory}
                                className="flex-1 py-3 bg-teal-600 text-white rounded-xl font-black uppercase tracking-widest hover:bg-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                {isMutatingInventory ? 'Saving...' : 'Receive Stock'}
                            </button>
                        </div>
                        </div>
                    </div>
                </div>
            )}

            {showBatchAdjustModal && (
                <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[80] flex items-center justify-center p-4">
                    <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
                        <div className="px-8 pt-8 pb-4 border-b border-slate-100 flex items-start justify-between gap-4">
                            <div>
                                <h3 className="text-xl font-black text-slate-800 uppercase tracking-widest">Adjust Selected Batches</h3>
                                <p className="mt-2 text-xs font-semibold text-slate-500">Selected batches only. This will not disable the whole drug category.</p>
                            </div>
                            <button type="button" onClick={closeBatchAdjustModal} className="p-2 rounded-full bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition-all">
                                <X size={20} />
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto px-8 py-6 space-y-4">
                        {(receiptError || inventoryError) && (
                            <div className="bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center">
                                <AlertCircle size={16} /> {receiptError || inventoryError}
                            </div>
                        )}
                        <div className="space-y-4">
                            <div className="text-sm font-semibold text-slate-600">Selected batches: {selectedBatchIds.size}</div>
                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Action</label>
                                <select
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={batchAdjustAction}
                                    onChange={(event) => setBatchAdjustAction(event.target.value as BatchAdjustAction)}
                                >
                                    <option value="REMOVE">Remove Selected Batches</option>
                                    <option value="DISABLE">Disable Selected Batches</option>
                                    <option value="ENABLE">Enable Selected Batches</option>
                                </select>
                            </div>
                            {batchAdjustAction === 'REMOVE' && (
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Remove Quantity (per selected batch)</label>
                                    <input
                                        type="number"
                                        min="0.01"
                                        step="0.01"
                                        className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                        value={batchRemoveQty}
                                        onChange={(event) => setBatchRemoveQty(event.target.value)}
                                        placeholder="Enter quantity to remove"
                                    />
                                </div>
                            )}
                            <div className="space-y-1">
                                <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Reason</label>
                                <textarea
                                    rows={3}
                                    className="w-full border border-slate-200 rounded-xl p-3 text-sm font-semibold outline-none focus:ring-4 focus:ring-teal-50"
                                    value={batchAdjustReason}
                                    onChange={(event) => setBatchAdjustReason(event.target.value)}
                                />
                                <div className="text-[11px] text-slate-500">
                                    This reason is recorded in the inventory audit log. Use the <span className="font-bold">View Logs</span> button to review.
                                </div>
                            </div>
                        </div>
                        <div className="mt-6 flex gap-3">
                            <button
                                type="button"
                                onClick={closeBatchAdjustModal}
                                className="flex-1 py-3 rounded-xl font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={submitBatchAdjust}
                                disabled={isMutatingInventory}
                                className="flex-1 py-3 bg-amber-600 text-white rounded-xl font-black uppercase tracking-widest hover:bg-amber-700 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                {isMutatingInventory ? 'Saving...' : batchAdjustAction === 'DISABLE' ? 'Disable Selected' : batchAdjustAction === 'ENABLE' ? 'Enable Selected' : 'Remove Quantity'}
                            </button>
                        </div>
                                </div>
                    </div>
                </div>
            )}
        </div>
    );
};
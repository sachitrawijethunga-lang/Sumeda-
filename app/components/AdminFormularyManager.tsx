import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Pill, PlusCircle, Search } from 'lucide-react';
import { OpenmrsDrugSearchItem, useInventory } from '../hooks/useInventory';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';

const UUID_SUFFIX_PATTERN = /\s*\((?=[^)]*[0-9a-f])(?=[^)]*(?:-|\.{3}|[0-9a-f]{6,}))[^)]*\)\s*$/i;
const toDisplayLabel = (value?: string | null) => String(value || '').replace(UUID_SUFFIX_PATTERN, '').trim();
const buildFormularyLabel = (primary?: string | null, strength?: string | null, form?: string | null) => {
    const base = toDisplayLabel(primary);
    const suffix = [String(strength || '').trim(), String(form || '').trim()].filter(Boolean).join(' ');
    if (!suffix) {
        return base;
    }
    return `${base} ${suffix}`.replace(/\s+/g, ' ').trim();
};

export const AdminFormularyManager: React.FC = () => {
    const {
        inventoryItems,
        inventoryError,
        isLoadingInventory,
        isMutatingInventory,
        clearInventoryError,
        loadInventory,
        searchOpenmrsDrugConcepts,
        addToInventoryCatalog,
        toggleInventoryItem,
    } = useInventory();

    const [query, setQuery] = useState('');
    const [results, setResults] = useState<OpenmrsDrugSearchItem[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    useEffect(() => {
        loadInventory(true).catch(() => {
            // Error is exposed through hook state.
        });
    }, [loadInventory]);

    useEffect(() => {
        const trimmed = query.trim();
        if (trimmed.length < 2) {
            setResults([]);
            setSearchError(null);
            return;
        }

        let active = true;
        const timer = window.setTimeout(async () => {
            setIsSearching(true);
            setSearchError(null);
            setSuccessMessage(null);

            try {
                const data = await searchOpenmrsDrugConcepts(trimmed, 30);
                if (active) {
                    setResults(data);
                }
            } catch (error) {
                if (active) {
                    setResults([]);
                    setSearchError(error instanceof Error ? error.message : 'Failed to search OpenMRS drug dictionary.');
                }
            } finally {
                if (active) {
                    setIsSearching(false);
                }
            }
        }, 350);

        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [query, searchOpenmrsDrugConcepts]);

    const localInventoryByUuid = useMemo(() => {
        return new Map(inventoryItems.map((item) => [item.openmrsConceptUuid, item]));
    }, [inventoryItems]);

    const normalizeDrugCore = (value?: string | null) => {
        return String(value || '')
            .toLowerCase()
            .replace(/\b\d+(?:\.\d+)?\s?(?:mg|g|mcg|ml|iu|units?)\b/gi, ' ')
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
    };

    const approvedLocalGenericCount = useMemo(() => {
        return inventoryItems.filter((item) => item.isActive !== false).length;
    }, [inventoryItems]);

    const trimmedQuery = query.trim();
    const isSearchMode = trimmedQuery.length >= 2;

    const localRows = useMemo(() => {
        return [...inventoryItems]
            .sort((left, right) => (left.genericName || '').localeCompare(right.genericName || ''))
            .map((item) => ({
                key: `local-${item.id}`,
                uuid: item.openmrsConceptUuid,
                genericName: buildFormularyLabel(item.fullConceptName || item.genericName, item.strength, item.form),
                display: buildFormularyLabel(item.fullConceptName || item.genericName, item.strength, item.form),
                localItem: item,
                localNameMismatch: false,
                localStatus: item.isActive ? 'Approved' : 'Inactive Locally',
            }));
    }, [inventoryItems]);

    const searchRows = useMemo(() => {
        return results.map((item) => {
            const localItem = localInventoryByUuid.get(item.uuid);
            const localNameMismatch = Boolean(
                localItem &&
                normalizeDrugCore(localItem.genericName) &&
                normalizeDrugCore(item.genericName || item.display) &&
                normalizeDrugCore(localItem.genericName) !== normalizeDrugCore(item.genericName || item.display)
            );

            return {
                key: `search-${item.uuid}`,
                uuid: item.uuid,
                genericName: toDisplayLabel(item.genericName || item.display),
                display: toDisplayLabel(item.display),
                localItem,
                localNameMismatch,
                localNameMismatchTarget: localItem?.genericName ?? null,
                localStatus: localItem
                    ? (localNameMismatch
                        ? `Already mapped to approved UUID: ${localItem.genericName}`
                        : (localItem.isActive ? 'Approved' : 'Inactive Locally'))
                    : 'Not Added',
            };
        });
    }, [results, localInventoryByUuid]);

    const tableRows = isSearchMode ? searchRows : localRows;

    const handleAddToLocalPharmacy = async (item: OpenmrsDrugSearchItem) => {
        setSearchError(null);
        setSuccessMessage(null);
        clearInventoryError();

        try {
            await addToInventoryCatalog({
                openmrsConceptUuid: item.uuid,
                genericName: item.genericName || item.display,
            });
            await loadInventory(true);
            setSuccessMessage(`${item.genericName || item.display} was added to local pharmacy formulary.`);
            showAppToast({ message: `${item.genericName || item.display} was added to local pharmacy formulary.`, type: 'success' });
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to add drug to local pharmacy.';
            setSearchError(message);
            showAppToast({ message, type: 'error' });
        }
    };

    const handleSetLocalApproval = async (itemId: string, isActive: boolean) => {
        setSearchError(null);
        setSuccessMessage(null);
        clearInventoryError();

        try {
            await toggleInventoryItem(itemId, {
                isActive,
                reason: isActive
                    ? 'Local formulary reactivated by admin.'
                    : 'Local formulary approval removed by admin.',
            });
            await loadInventory(true);
            const message = isActive
                ? 'Formulary item reactivated successfully.'
                : 'Formulary approval removed successfully.';
            setSuccessMessage(message);
            showAppToast({ message, type: 'success' });
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to update local formulary approval status.';
            setSearchError(message);
            showAppToast({ message, type: 'error' });
        }
    };

    return (
        <div className="space-y-4">
            <div>
                <p className="text-sm font-semibold text-slate-600">
                    Search the global OpenMRS/CIEL drug dictionary and approve only selected items for local pharmacy use.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                    Approved local items now keep the full drug label so dose and form remain visible during receiving and prescribing.
                </p>
            </div>

            <div className="relative w-full">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                    type="text"
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setSearchError(null);
                        clearInventoryError();
                    }}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                        }
                    }}
                    className="w-full border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 outline-none focus:ring-4 focus:ring-teal-50"
                    placeholder="Search CIEL/OpenMRS drug concepts (min 2 characters)"
                />
            </div>
            {(searchError || inventoryError || successMessage) && (
                <div className="space-y-2">
                    {searchError && (
                        <div className="bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2">
                            <AlertCircle size={16} /> {searchError}
                        </div>
                    )}
                    {inventoryError && (
                        <div className="bg-rose-50 text-rose-700 border border-rose-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2">
                            <AlertCircle size={16} /> {inventoryError}
                        </div>
                    )}
                    {successMessage && (
                        <div className="bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2">
                            <CheckCircle2 size={16} /> {successMessage}
                        </div>
                    )}
                </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-500">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                        Approved local items: <span className="font-bold text-slate-700">{approvedLocalGenericCount.toLocaleString()}</span>
                    </span>
                    <button
                        type="button"
                        onClick={() => {
                            const rows = tableRows.map((row) => ({
                                uuid: row.uuid,
                                genericName: row.genericName,
                                display: row.display,
                                localStatus: row.localStatus,
                            }));

                            if (rows.length === 0) {
                                const message = isSearchMode
                                    ? 'No master catalog search rows are available to export.'
                                    : 'No local formulary rows are available to export.';
                                setSearchError(message);
                                showAppToast({ message, type: 'warning' });
                                return;
                            }

                            const exported = exportToCSV(rows, `master_catalog_search_${new Date().toISOString().slice(0, 10)}.csv`);
                            if (!exported) {
                                const message = 'CSV export failed. Please retry or check browser download settings.';
                                setSearchError(message);
                                showAppToast({ message, type: 'error' });
                                return;
                            }

                            setSuccessMessage(`Exported ${rows.length} catalog row${rows.length === 1 ? '' : 's'} to CSV.`);
                            showAppToast({ message: `Exported ${rows.length} catalog row${rows.length === 1 ? '' : 's'} to CSV.`, type: 'success' });
                        }}
                        className="btn-secondary"
                    >
                        <Download size={12} /> Export Results
                    </button>
                </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="min-w-[820px] w-full text-sm text-left">
                    <thead className="border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-500">
                        <tr>
                            <th className="px-4 py-3">Generic Name</th>
                            <th className="px-4 py-3">OpenMRS Display</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {isLoadingInventory && (
                            <tr>
                                <td colSpan={4} className="px-4 py-6 text-center text-slate-500 font-semibold">
                                    Loading local formulary...
                                </td>
                            </tr>
                        )}

                        {!isLoadingInventory && !isSearchMode && tableRows.length === 0 && (
                            <tr>
                                <td colSpan={4} className="px-4 py-8 text-center text-slate-500 font-semibold">
                                    No local formulary items yet. Search OpenMRS concepts and add approved items.
                                </td>
                            </tr>
                        )}

                        {!isLoadingInventory && isSearchMode && isSearching && (
                            <tr>
                                <td colSpan={4} className="px-4 py-8 text-center text-slate-500 font-semibold">
                                    Searching OpenMRS drug concepts...
                                </td>
                            </tr>
                        )}

                        {!isLoadingInventory && isSearchMode && !isSearching && tableRows.length === 0 && (
                            <tr>
                                <td colSpan={4} className="px-4 py-8 text-center text-slate-500 font-semibold">
                                    No matching drug concepts found.
                                </td>
                            </tr>
                        )}

                        {!isLoadingInventory &&
                            (!isSearchMode || !isSearching) &&
                            tableRows.map((row) => {
                                const localItem = row.localItem;
                                const alreadyApproved = Boolean(localItem && !row.localNameMismatch);
                                const canDeactivate = Boolean(localItem?.isActive) && !row.localNameMismatch;
                                const canReactivate = Boolean(localItem && !localItem.isActive) && !row.localNameMismatch;

                                return (
                                    <tr key={row.key} className="hover:bg-slate-50/70">
                                        <td className="px-4 py-3">
                                            <div className="font-semibold text-slate-800">{row.genericName}</div>
                                        </td>
                                        <td className="px-4 py-3 text-slate-700">{row.display}</td>
                                        <td className="px-4 py-3">
                                            {alreadyApproved ? (
                                                <span
                                                    className={localItem?.isActive ? 'badge-success' : 'badge-warning'}
                                                >
                                                    {localItem?.isActive ? 'Approved' : 'Inactive Locally'}
                                                </span>
                                            ) : row.localNameMismatch ? (
                                                <span
                                                    className="badge-warning"
                                                    title={`This brand name maps to the same drug concept as \"${(row as any).localNameMismatchTarget || 'an approved drug'}\" in your formulary. Only one entry per UUID is allowed.`}
                                                >
                                                    UUID Already Approved
                                                </span>
                                            ) : (
                                                <span className="badge-muted">
                                                    Not Added
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                                                {canDeactivate && (
                                                    <button
                                                        type="button"
                                                        disabled={isMutatingInventory}
                                                        onClick={() => {
                                                            void handleSetLocalApproval(localItem!.id, false);
                                                        }}
                                                        className="btn-danger disabled:opacity-60 disabled:cursor-not-allowed"
                                                    >
                                                        Remove Approval
                                                    </button>
                                                )}
                                                {canReactivate && (
                                                    <button
                                                        type="button"
                                                        disabled={isMutatingInventory}
                                                        onClick={() => {
                                                            void handleSetLocalApproval(localItem!.id, true);
                                                        }}
                                                        className="btn-secondary bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-60 disabled:cursor-not-allowed"
                                                    >
                                                        Reactivate
                                                    </button>
                                                )}
                                                {!alreadyApproved && !row.localNameMismatch && (
                                                    <button
                                                        type="button"
                                                        disabled={isMutatingInventory}
                                                        onClick={() => handleAddToLocalPharmacy({
                                                            uuid: row.uuid,
                                                            display: row.display,
                                                            genericName: row.genericName,
                                                        })}
                                                        className="btn-secondary bg-teal-50 text-teal-700 hover:bg-teal-100 disabled:opacity-60 disabled:cursor-not-allowed"
                                                    >
                                                        <PlusCircle size={12} /> Add to Local Pharmacy
                                                    </button>
                                                )}
                                                {alreadyApproved && localItem?.isActive && (
                                                    <span className="badge-success">
                                                        <CheckCircle2 size={12} /> Added
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                    </tbody>
                </table>
            </div>

            <div className="flex items-center gap-2 text-sm text-slate-500 font-medium">
                <Pill size={13} className="text-teal-600" />
                Receive Stock only shows active drugs approved in this local formulary.
            </div>
        </div>
    );
};

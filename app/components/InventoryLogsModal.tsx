import React, { useEffect, useState } from 'react';
import { X, Clock, AlertCircle, Download } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';

interface InventoryLogsModalProps {
    onClose: () => void;
}

export const InventoryLogsModal: React.FC<InventoryLogsModalProps> = ({ onClose }) => {
    const [logs, setLogs] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const fetchLogs = async () => {
            try {
                const res = await fetch('/api/inventory/logs', { credentials: 'include' });
                if (!res.ok) throw new Error('Failed to fetch logs');
                const data = await res.json();
                setLogs(data);
            } catch (err: any) {
                setError(err.message);
            } finally {
                setIsLoading(false);
            }
        };
        fetchLogs();
    }, []);

    const toReadableReason = (entry: any) => {
        const explicitReason = String(entry?.reason || '').trim();
        if (explicitReason) {
            return explicitReason;
        }

        const metadata = entry?.metadata || {};
        const genericName = String(metadata?.genericName || '').trim();
        const quantityDelta = Number(metadata?.quantityDelta || 0);
        const batchNumber = String(metadata?.batchNumber || '').trim();

        if (entry?.action === 'INVENTORY_RECEIPT') {
            return `Stock receipt recorded${genericName ? ` for ${genericName}` : ''}${batchNumber ? ` (batch ${batchNumber})` : ''}.`;
        }

        if (entry?.action === 'INVENTORY_ADJUST' && Number.isFinite(quantityDelta) && quantityDelta !== 0) {
            return `Manual stock adjustment applied (${quantityDelta > 0 ? '+' : ''}${quantityDelta}).`;
        }

        if (entry?.action === 'INVENTORY_DISABLE') {
            return 'Inventory item was disabled by an administrator.';
        }

        if (entry?.action === 'INVENTORY_ENABLE') {
            return 'Inventory item was enabled by an administrator.';
        }

        return 'No reason was supplied for this action.';
    };

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-6xl p-8 max-h-[90vh] flex flex-col">
                <div className="flex justify-between items-center mb-6">
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-widest flex items-center gap-2">
                        <Clock className="text-teal-600" /> Inventory Action Logs
                    </h3>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                if (logs.length === 0) {
                                    showAppToast({ message: 'No data available to export', type: 'warning' });
                                    return;
                                }

                                const rows = logs.map((entry) => ({
                                    createdAt: entry.createdAt,
                                    action: entry.action,
                                    entityType: entry.entityType,
                                    entityId: entry.entityId,
                                    actorEmail: entry.actorEmail || '',
                                    actorUserId: entry.actorUserId || '',
                                    reason: toReadableReason(entry),
                                }));
                                const exported = exportToCSV(rows, `inventory_logs_${new Date().toISOString().slice(0, 10)}.csv`);
                                if (!exported) {
                                    showAppToast({ message: 'Export failed. Please retry.', type: 'error' });
                                }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-700 hover:bg-slate-50"
                        >
                            <Download size={14} /> Export CSV
                        </button>
                        <button onClick={onClose} className="p-2 bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 rounded-full transition-all">
                            <X size={24} />
                        </button>
                    </div>
                </div>

                {error ? (
                    <div className="bg-rose-50 text-rose-700 py-3 px-4 rounded-xl font-bold flex gap-2 items-center">
                        <AlertCircle size={18} /> {error}
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
                        {isLoading ? (
                            <div className="text-center py-10 text-slate-400 font-semibold animate-pulse">Loading logs...</div>
                        ) : logs.length === 0 ? (
                            <div className="text-center py-10 text-slate-400 font-semibold">No logs recorded yet.</div>
                        ) : (
                            <table className="w-full text-sm text-left">
                                <thead className="bg-slate-50 text-[10px] uppercase font-black text-slate-500 tracking-widest border-b border-slate-100 sticky top-0">
                                    <tr>
                                        <th className="px-4 py-3">Date</th>
                                        <th className="px-4 py-3">Action</th>
                                        <th className="px-4 py-3">Item / Entity</th>
                                        <th className="px-4 py-3">User</th>
                                        <th className="px-4 py-3">Reason / Note</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {logs.map((l: any) => (
                                        <tr key={l.id} className="hover:bg-slate-50 transition-colors">
                                            <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                                            <td className="px-4 py-3 font-semibold">
                                                <span className={`px-2 py-1 rounded inline-block text-[10px] uppercase tracking-wider ${l.action.includes('ADJUST') ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}>
                                                    {l.action.replace('INVENTORY_', '')}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-slate-700 font-medium">
                                                {l.metadata?.genericName || l.entityId.slice(0,8)}
                                                {l.metadata?.quantityDelta && (
                                                    <span className={`ml-2 text-xs font-black ${l.metadata.quantityDelta > 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                        {l.metadata.quantityDelta > 0 ? '+' : ''}{l.metadata.quantityDelta}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-slate-500">{l.actorEmail || l.actorUserId || 'System'}</td>
                                            <td className="px-4 py-3 text-slate-600 italic min-w-[260px] whitespace-pre-wrap break-words" title={toReadableReason(l)}>
                                                {toReadableReason(l)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

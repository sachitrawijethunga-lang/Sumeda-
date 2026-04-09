import React, { useState, useEffect } from 'react';
import { Role } from '../types';
import { Key, Plus, Trash2, Copy, Check, ShieldAlert, Download } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';
import { AppDialog } from './AppDialog';

// Authentication is now handled via HTTP-only cookies
// getAuthHeaders is no longer needed - use credentials: 'include' in fetch calls

export const StaffCodeManager: React.FC = () => {
    const [codes, setCodes] = useState<{ id: string, role: string }[]>([]);
    const [newCode, setNewCode] = useState('');
    const [newRole, setNewRole] = useState<Role>(Role.NURSE);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [codePendingDelete, setCodePendingDelete] = useState<string | null>(null);
    const [deleteReason, setDeleteReason] = useState('');

    const parseApiError = async (response: Response): Promise<string> => {
        try {
            const payload = await response.json();
            if (typeof payload?.error === 'string' && payload.error.trim()) {
                return payload.error.trim();
            }
        } catch {
            // Ignore parse failures.
        }

        return `Request failed (${response.status})`;
    };

    useEffect(() => {
        let isMounted = true;

        const loadCodes = async () => {
            setIsLoading(true);
            try {
                const response = await fetch('/api/admin/staff-codes', {
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    credentials: 'include'
                });

                if (!response.ok) {
                    throw new Error(`Failed to fetch staff codes (${response.status})`);
                }

                const data = await response.json();
                if (isMounted) {
                    setCodes(Array.isArray(data) ? data : []);
                }
            } catch (error) {
                console.error('Failed to fetch staff codes:', error);
                if (isMounted) {
                    setCodes([]);
                    setError('Failed to load staff codes.');
                }
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        loadCodes();

        return () => {
            isMounted = false;
        };
    }, []);

    const handleAddCode = async () => {
        if (!newCode) return;
        setIsLoading(true);
        setError(null);
        try {
            const response = await fetch('/api/admin/staff-codes', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({
                    id: newCode,
                    role: newRole
                })
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            const created = await response.json();
            setCodes(prev => [created, ...prev.filter(c => c.id !== created.id)]);
            setNewCode('');
        } catch (error) {
            console.error('Failed to create staff code:', error);
            setError(error instanceof Error ? error.message : 'Failed to create staff code.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteCode = async (id: string, reason: string) => {
        try {
            setIsLoading(true);
            setError(null);

            const query = new URLSearchParams({ reason });
            const response = await fetch(`/api/admin/staff-codes/${encodeURIComponent(id)}?${query.toString()}`, {
                method: 'DELETE',
                credentials: 'include'
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            setCodes(prev => prev.filter(code => code.id !== id));
            setCodePendingDelete(null);
            setDeleteReason('');
        } catch (error) {
            console.error('Failed to delete staff code:', error);
            setError(error instanceof Error ? error.message : 'Failed to delete staff code.');
        } finally {
            setIsLoading(false);
        }
    };

    const copyToClipboard = async (text: string) => {
        setError(null);
        try {
            await navigator.clipboard.writeText(text);
            setCopiedId(text);
            setTimeout(() => setCopiedId(null), 2000);
        } catch {
            setError('Copy failed. Clipboard access may be blocked by the browser.');
        }
    };

    return (
        <div className="space-y-6">
            {error ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                    {error}
                </div>
            ) : null}

            <div className="bg-amber-50 border border-amber-100 p-4 rounded-2xl flex items-start gap-3 mb-6">
                <ShieldAlert className="text-amber-600 shrink-0 mt-0.5" size={18} />
                <div className="text-xs text-amber-800 leading-relaxed">
                    <p className="mb-1 font-bold tracking-wide">Security Notice</p>
                    Staff registration codes are now managed server-side. Codes generated here are required for new staff members to register. Never share these codes publicly.
                </div>
            </div>

            <div className="flex flex-col md:flex-row gap-4 items-end bg-slate-50 p-6 rounded-3xl border border-slate-100">
                <div className="flex-1 w-full">
                    <label className="field-label mb-2 block">New Secret Code</label>
                    <input 
                        type="text" 
                        value={newCode}
                        onChange={(e) => setNewCode(e.target.value)}
                        placeholder="e.g. NURSE-SEC-2026"
                        className="field-input w-full bg-white px-4 py-2.5 text-sm font-semibold"
                    />
                </div>
                <div className="w-full md:w-48">
                    <label className="field-label mb-2 block">Role to Grant</label>
                    <select 
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value as Role)}
                        className="field-input w-full bg-white px-4 py-2.5 text-sm font-semibold"
                    >
                        <option value={Role.DOCTOR}>Doctor</option>
                        <option value={Role.NURSE}>Nurse</option>
                        <option value={Role.ADMIN}>Admin</option>
                    </select>
                </div>
                <button 
                    type="button"
                    onClick={handleAddCode}
                    disabled={isLoading || !newCode}
                    className="btn-primary w-full justify-center bg-slate-900 p-3 hover:bg-slate-800 md:w-auto"
                >
                    <Plus size={20} />
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="col-span-full flex justify-end">
                    <button
                        type="button"
                        onClick={() => {
                            const exported = exportToCSV(
                                codes.map((code) => ({
                                    code: code.id,
                                    role: code.role,
                                })),
                                `staff_registration_codes_${new Date().toISOString().slice(0, 10)}.csv`
                            );
                            if (!exported) {
                                setError('CSV export failed. Please retry or check browser download settings.');
                            }
                        }}
                        className="btn-secondary"
                    >
                        <Download size={14} /> Export CSV
                    </button>
                </div>

                {codes.length === 0 ? (
                    <div className="col-span-full py-12 text-center border-2 border-dashed border-slate-100 rounded-[40px]">
                        <p className="text-slate-400 text-sm font-medium">No active registration codes. Create one above.</p>
                    </div>
                ) : (
                    codes.map((code) => (
                        <div key={code.id} className="flex items-center justify-between p-4 bg-white border border-slate-100 rounded-2xl shadow-sm hover:border-teal-200 transition-all group">
                            <div className="flex items-center gap-4">
                                <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400 group-hover:bg-teal-50 group-hover:text-teal-600 transition-colors">
                                    <Key size={18} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <span className="font-bold text-slate-800">{code.id}</span>
                                        <button 
                                            type="button"
                                            onClick={() => copyToClipboard(code.id)}
                                            className="btn-ghost px-1.5 py-1.5 text-slate-400 hover:bg-teal-50 hover:text-teal-600"
                                            title="Copy to clipboard"
                                        >
                                            {copiedId === code.id ? <Check size={14} className="text-teal-600" /> : <Copy size={14} />}
                                        </button>
                                    </div>
                                    <span className="badge-muted">{code.role}</span>
                                </div>
                            </div>
                            <button 
                                type="button"
                                onClick={() => {
                                    setCodePendingDelete(code.id);
                                    setDeleteReason('');
                                }}
                                className="btn-ghost px-2 py-2 text-slate-300 hover:bg-red-50 hover:text-red-500"
                                title="Delete code"
                            >
                                <Trash2 size={18} />
                            </button>
                        </div>
                    ))
                )}
            </div>

            {codePendingDelete ? (
                <AppDialog
                    title="Delete staff registration code"
                    description={`Record why code ${codePendingDelete} should be deleted.`}
                    onClose={() => {
                        if (!isLoading) {
                            setCodePendingDelete(null);
                            setDeleteReason('');
                        }
                    }}
                    footer={
                        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                            <button
                                type="button"
                                onClick={() => {
                                    setCodePendingDelete(null);
                                    setDeleteReason('');
                                }}
                                className="btn-secondary"
                                disabled={isLoading}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDeleteCode(codePendingDelete, deleteReason.trim())}
                                className="btn-danger"
                                disabled={isLoading || !deleteReason.trim()}
                            >
                                {isLoading ? 'Deleting...' : 'Delete code'}
                            </button>
                        </div>
                    }
                >
                    <div className="space-y-4">
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                            Deleted registration codes can no longer be used for onboarding.
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="staff-code-delete-reason" className="field-label">Deletion reason</label>
                            <textarea
                                id="staff-code-delete-reason"
                                value={deleteReason}
                                onChange={(event) => setDeleteReason(event.target.value)}
                                className="field-input min-h-[110px] px-3 py-3 text-sm font-medium text-slate-900"
                                placeholder="Enter the required reason for deleting this code."
                                disabled={isLoading}
                            />
                        </div>
                    </div>
                </AppDialog>
            ) : null}
        </div>
    );
};

import React, { useState, useEffect } from 'react';
import { Role } from '../types';
import { Key, Plus, Trash2, Copy, Check, ShieldAlert, Download } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';

// Authentication is now handled via HTTP-only cookies
// getAuthHeaders is no longer needed - use credentials: 'include' in fetch calls

export const StaffCodeManager: React.FC = () => {
    const [codes, setCodes] = useState<{ id: string, role: string }[]>([]);
    const [newCode, setNewCode] = useState('');
    const [newRole, setNewRole] = useState<Role>(Role.NURSE);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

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

    const handleDeleteCode = async (id: string) => {
        const reasonInput = window.prompt('Enter a mandatory reason for deleting this staff registration code:');
        const reason = (reasonInput || '').trim();
        if (!reason) {
            setError('A reason is required to delete a staff registration code.');
            return;
        }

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
                    <p className="font-bold mb-1 uppercase tracking-wider">Security Notice</p>
                    Staff registration codes are now managed server-side. Codes generated here are required for new staff members to register. Never share these codes publicly.
                </div>
            </div>

            <div className="flex flex-col md:flex-row gap-4 items-end bg-slate-50 p-6 rounded-3xl border border-slate-100">
                <div className="flex-1 w-full">
                    <label className="block text-[10px] font-black uppercase text-slate-500 tracking-widest mb-2">New Secret Code</label>
                    <input 
                        type="text" 
                        value={newCode}
                        onChange={(e) => setNewCode(e.target.value)}
                        placeholder="e.g. NURSE-SEC-2026"
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-teal-500"
                    />
                </div>
                <div className="w-full md:w-48">
                    <label className="block text-[10px] font-black uppercase text-slate-500 tracking-widest mb-2">Role to Grant</label>
                    <select 
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value as Role)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-teal-500"
                    >
                        <option value={Role.DOCTOR}>Doctor</option>
                        <option value={Role.NURSE}>Nurse</option>
                        <option value={Role.ADMIN}>Admin</option>
                    </select>
                </div>
                <button 
                    onClick={handleAddCode}
                    disabled={isLoading || !newCode}
                    className="bg-slate-900 text-white p-3 rounded-xl hover:bg-slate-800 transition-colors disabled:opacity-50 w-full md:w-auto flex items-center justify-center"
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
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-700 hover:bg-slate-50 transition-all"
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
                                            onClick={() => copyToClipboard(code.id)}
                                            className="text-slate-400 hover:text-teal-600 transition-colors"
                                            title="Copy to clipboard"
                                        >
                                            {copiedId === code.id ? <Check size={14} className="text-teal-600" /> : <Copy size={14} />}
                                        </button>
                                    </div>
                                    <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">{code.role}</span>
                                </div>
                            </div>
                            <button 
                                onClick={() => handleDeleteCode(code.id)}
                                className="text-slate-300 hover:text-red-500 p-2 transition-colors"
                                title="Delete code"
                            >
                                <Trash2 size={18} />
                            </button>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
};

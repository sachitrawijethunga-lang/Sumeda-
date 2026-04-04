import React, { useEffect, useState } from 'react';
import { Download, AlertCircle } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';

type StaffUser = {
    id: string;
    email: string;
    role: 'DOCTOR' | 'NURSE' | 'ADMIN' | string;
    name: string;
    active: boolean;
};

export const StaffAccessManager: React.FC = () => {
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isMutating, setIsMutating] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const parseApiError = async (response: Response): Promise<string> => {
        try {
            const payload = await response.json();
            if (typeof payload?.error === 'string' && payload.error.trim()) {
                return payload.error.trim();
            }
        } catch {
            // Ignore parsing errors.
        }

        return `Request failed (${response.status}).`;
    };

    const loadStaffUsers = async () => {
        setIsLoading(true);
        try {
            const response = await fetch('/api/admin/staff-users', {
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error(`Failed to load staff users (${response.status}).`);
            }

            const payload = await response.json();
            setStaffUsers(Array.isArray(payload) ? payload : []);
        } catch (error) {
            console.error('Failed to load staff users:', error);
            setStaffUsers([]);
            setError('Failed to load staff users.');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadStaffUsers();
    }, []);

    const toggleAccess = async (user: StaffUser) => {
        try {
            setIsMutating(true);
            setError(null);

            let reason: string | undefined;
            if (user.active) {
                const input = window.prompt('Enter a mandatory reason for restricting this staff account:');
                const normalized = (input || '').trim();
                if (!normalized) {
                    showAppToast({ message: 'A reason is required to restrict staff access.', type: 'error' });
                    setIsMutating(false);
                    return;
                }
                reason = normalized;
            }

            const response = await fetch(`/api/admin/staff-users/${encodeURIComponent(user.id)}/access`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({ active: !user.active, reason }),
            });

            if (!response.ok) {
                const errorMsg = await parseApiError(response);
                throw new Error(errorMsg);
            }

            const updated = await response.json();
            setStaffUsers(prev => prev.map(item => (item.id === updated.id ? updated : item)));
            const successMsg = user.active ? 'Staff access restricted successfully.' : 'Staff access granted successfully.';
            showAppToast({ message: successMsg, type: 'success' });
        } catch (error) {
            console.error('Failed to update staff access:', error);
            const errorMsg = error instanceof Error ? error.message : 'Failed to update staff access.';
            setError(errorMsg);
            showAppToast({ message: errorMsg, type: 'error' });
        } finally {
            setIsMutating(false);
        }
    };

    return (
        <div className="space-y-4">
            {error ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {error}
                </div>
            ) : null}
            {isLoading ? (
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Loading staff access...</div>
            ) : null}

            {staffUsers.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm font-medium text-slate-500">
                    No registered doctor or nurse accounts found.
                </div>
            ) : (
                <div className="space-y-3">
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={() => {
                                const exported = exportToCSV(
                                    staffUsers.map((user) => ({
                                        id: user.id,
                                        name: user.name,
                                        email: user.email,
                                        role: user.role,
                                        status: user.active ? 'Active' : 'Restricted',
                                    })),
                                    `staff_access_snapshot_${new Date().toISOString().slice(0, 10)}.csv`
                                );
                                if (!exported) {
                                    const errMsg = 'CSV export failed. Please retry or check browser download settings.';
                                    setError(errMsg);
                                    showAppToast({ message: errMsg, type: 'error' });
                                } else {
                                    showAppToast({ message: 'Staff access report exported successfully.', type: 'success' });
                                }
                            }}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-700 hover:bg-slate-50 transition-all active:scale-95"
                        >
                            <Download size={14} /> Export CSV
                        </button>
                    </div>

                    {staffUsers.map(user => (
                        <div key={user.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
                            <div className="flex items-center gap-3">
                                <div>
                                    <div className="text-sm font-bold text-slate-800">{user.name}</div>
                                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{user.role} • {user.email}</div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                {user.email !== 'admin@emrflex.local' && (
                                    <button
                                        type="button"
                                        disabled={isMutating}
                                        onClick={() => toggleAccess(user)}
                                        className={`rounded-xl px-4 py-2 text-xs font-black uppercase tracking-wider transition-all ${
                                            user.active
                                                ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                        } ${isMutating ? 'opacity-60 cursor-not-allowed' : ''}`}
                                    >
                                        {user.active ? 'Restrict Access' : 'Grant Access'}
                                    </button>
                                )}
                                <span className={`text-[10px] font-black uppercase tracking-wider ${user.active ? 'text-emerald-600' : 'text-rose-600'}`}>
                                    {user.active ? 'Active' : 'Restricted'}
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

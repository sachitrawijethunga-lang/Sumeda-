import React, { useEffect, useMemo, useState } from 'react';
import { Download, AlertCircle } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';
import { AppDialog } from './AppDialog';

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
    const [selectedUser, setSelectedUser] = useState<StaffUser | null>(null);
    const [restrictionReason, setRestrictionReason] = useState('');

    const reasonError = useMemo(() => {
        if (!selectedUser?.active) {
            return null;
        }
        return restrictionReason.trim() ? null : 'A reason is required before restricting staff access.';
    }, [restrictionReason, selectedUser]);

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

    const toggleAccess = async (user: StaffUser, reason?: string) => {
        try {
            setIsMutating(true);
            setError(null);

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
            setSelectedUser(null);
            setRestrictionReason('');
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

    const beginToggleAccess = (user: StaffUser) => {
        if (!user.active) {
            void toggleAccess(user);
            return;
        }
        setSelectedUser(user);
        setRestrictionReason('');
    };

    const closeRestrictionDialog = () => {
        if (isMutating) {
            return;
        }
        setSelectedUser(null);
        setRestrictionReason('');
    };

    return (
        <div className="space-y-4">
            {error ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {error}
                </div>
            ) : null}
            {isLoading ? (
                <div className="text-sm font-semibold text-slate-500">Loading staff access...</div>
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
                            className="btn-secondary"
                        >
                            <Download size={14} /> Export CSV
                        </button>
                    </div>

                    {staffUsers.map(user => (
                        <div key={user.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 gap-3">
                            <div className="flex items-center gap-3">
                                <div>
                                    <div className="text-sm font-bold text-slate-800">{user.name}</div>
                                    <div className="text-sm font-medium text-slate-500">{user.role} • {user.email}</div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                {user.email !== 'admin@emrflex.local' && (
                                    <button
                                        type="button"
                                        disabled={isMutating}
                                        onClick={() => beginToggleAccess(user)}
                                        className={`${user.active ? 'btn-danger' : 'btn-secondary'} ${isMutating ? 'opacity-60 cursor-not-allowed' : ''}`}
                                    >
                                        {user.active ? 'Restrict access' : 'Grant access'}
                                    </button>
                                )}
                                <span className={user.active ? 'badge-success' : 'badge-danger'}>
                                    {user.active ? 'Active' : 'Restricted'}
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {selectedUser ? (
                <AppDialog
                    title="Restrict staff access"
                    description={`Record why ${selectedUser.name} should temporarily lose access.`}
                    onClose={closeRestrictionDialog}
                    footer={
                        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                            <button type="button" onClick={closeRestrictionDialog} className="btn-secondary" disabled={isMutating}>
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => void toggleAccess(selectedUser, restrictionReason.trim())}
                                className="btn-danger"
                                disabled={isMutating || Boolean(reasonError)}
                            >
                                {isMutating ? 'Restricting...' : 'Restrict access'}
                            </button>
                        </div>
                    }
                >
                    <div className="space-y-4">
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                            This staff member will not be able to sign in until access is granted again.
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="staff-restriction-reason" className="field-label">Restriction reason</label>
                            <textarea
                                id="staff-restriction-reason"
                                value={restrictionReason}
                                onChange={(event) => setRestrictionReason(event.target.value)}
                                className="field-input min-h-[110px] px-3 py-3 text-sm font-medium text-slate-900"
                                placeholder="Enter the required reason for restricting this account."
                                disabled={isMutating}
                            />
                            {reasonError ? <p className="text-sm font-medium text-red-600">{reasonError}</p> : null}
                        </div>
                    </div>
                </AppDialog>
            ) : null}
        </div>
    );
};

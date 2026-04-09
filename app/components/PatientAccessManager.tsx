import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';
import { AppDialog } from './AppDialog';

type PatientUser = {
    id: string;
    identifier: string;
    email: string;
    nic: string;
    role: 'PATIENT' | string;
    name: string;
    patientId?: string;
    active: boolean;
    lastLoginAt?: string;
};

export const PatientAccessManager: React.FC = () => {
    const [patientUsers, setPatientUsers] = useState<PatientUser[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isMutating, setIsMutating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [selectedUser, setSelectedUser] = useState<PatientUser | null>(null);
    const [restrictionReason, setRestrictionReason] = useState('');

    const reasonError = useMemo(() => {
        if (!selectedUser?.active) {
            return null;
        }
        return restrictionReason.trim() ? null : 'A reason is required before restricting patient access.';
    }, [restrictionReason, selectedUser]);

    const parseApiError = async (response: Response): Promise<string> => {
        try {
            const payload = await response.json();
            if (typeof payload?.error === 'string' && payload.error.trim()) {
                return payload.error.trim();
            }
        } catch {
            // Ignore parse failures.
        }
        return `Request failed (${response.status}).`;
    };

    const loadPatientUsers = async () => {
        setIsLoading(true);
        setError(null);
        try {
            const response = await fetch('/api/admin/patient-users', {
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error(`Failed to load patient users (${response.status}).`);
            }

            const payload = await response.json();
            setPatientUsers(Array.isArray(payload) ? payload : []);
        } catch (err: any) {
            console.error('Failed to load patient users:', err);
            setPatientUsers([]);
            setError(err?.message || 'Failed to load patient users.');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadPatientUsers();
    }, []);

    const toggleAccess = async (user: PatientUser, reason?: string) => {
        try {
            setIsMutating(true);
            setError(null);

            const response = await fetch(`/api/admin/patient-users/${encodeURIComponent(user.id)}/access`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({ active: !user.active, reason }),
            });

            if (!response.ok) {
                throw new Error(await parseApiError(response));
            }

            const updated = (await response.json()) as PatientUser;
            setPatientUsers(prev => prev.map(item => (item.id === updated.id ? updated : item)));
            setSelectedUser(null);
            setRestrictionReason('');
            showAppToast({
                message: user.active ? 'Patient access restricted successfully.' : 'Patient access granted successfully.',
                type: 'success',
            });
        } catch (err: any) {
            console.error('Failed to update patient access:', err);
            const msg = err?.message || 'Failed to update patient access.';
            setError(msg);
            showAppToast({ message: msg, type: 'error' });
        } finally {
            setIsMutating(false);
        }
    };

    const beginToggleAccess = (user: PatientUser) => {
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
                <div className="text-sm font-semibold text-slate-500">Loading patient access...</div>
            ) : null}

            {patientUsers.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm font-medium text-slate-500">
                    No patient portal accounts found.
                </div>
            ) : (
                <div className="space-y-3">
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={() => {
                                const exported = exportToCSV(
                                    patientUsers.map((user) => ({
                                        id: user.id,
                                        name: user.name,
                                        identifier: user.identifier,
                                        email: user.email,
                                        nic: user.nic,
                                        patientId: user.patientId || '',
                                        lastLoginAt: user.lastLoginAt || '',
                                        status: user.active ? 'Active' : 'Restricted',
                                    })),
                                    `patient_access_snapshot_${new Date().toISOString().slice(0, 10)}.csv`
                                );
                                if (!exported) {
                                    const msg = 'CSV export failed. Please retry.';
                                    setError(msg);
                                    showAppToast({ message: msg, type: 'error' });
                                } else {
                                    showAppToast({ message: 'Patient access report exported successfully.', type: 'success' });
                                }
                            }}
                            className="btn-secondary"
                        >
                            <Download size={14} /> Export CSV
                        </button>
                    </div>

                    {patientUsers.map((user) => (
                        <div key={user.id} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-4 md:flex-row md:items-center md:justify-between">
                            <div>
                                <div className="text-sm font-bold text-slate-800">{user.name}</div>
                                <div className="text-sm font-medium text-slate-500 break-all">
                                    {user.email || user.identifier}
                                    {user.nic ? ` • ${user.nic}` : ''}
                                </div>
                                <div className="mt-1 text-xs text-slate-400">
                                    Patient ID: {user.patientId || 'Not linked'}
                                    {user.lastLoginAt ? ` • Last Login: ${new Date(user.lastLoginAt).toLocaleString()}` : ''}
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className={user.active ? 'badge-success' : 'badge-danger'}>
                                    {user.active ? 'Active' : 'Restricted'}
                                </span>
                                <button
                                    type="button"
                                    disabled={isMutating}
                                    onClick={() => beginToggleAccess(user)}
                                    className={`${user.active ? 'btn-danger' : 'btn-secondary'} ${isMutating ? 'cursor-not-allowed opacity-60' : ''}`}
                                    aria-label={user.active ? `Restrict access for ${user.name}` : `Grant access for ${user.name}`}
                                >
                                    {user.active ? 'Restrict access' : 'Grant access'}
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {selectedUser ? (
                <AppDialog
                    title="Restrict patient portal access"
                    description={`Record why ${selectedUser.name} should temporarily lose portal access.`}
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
                            Patients will no longer be able to sign in until access is granted again.
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="restriction-reason" className="field-label">
                                Restriction reason
                            </label>
                            <textarea
                                id="restriction-reason"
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

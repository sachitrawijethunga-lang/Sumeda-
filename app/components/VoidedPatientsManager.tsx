import React from 'react';
import { RotateCcw, AlertCircle } from 'lucide-react';
import { Patient } from '../types';
import { AppDialog } from './AppDialog';

type VoidedPatientRow = Patient & {
    openmrsUuid?: string;
};

export const VoidedPatientsManager: React.FC = () => {
    const [voidedPatients, setVoidedPatients] = React.useState<VoidedPatientRow[]>([]);
    const [isLoading, setIsLoading] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [restoringId, setRestoringId] = React.useState<string | null>(null);
    const [patientPendingRestore, setPatientPendingRestore] = React.useState<VoidedPatientRow | null>(null);

    const loadVoidedPatients = React.useCallback(async () => {
        setIsLoading(true);
        setError(null);

        try {
            const response = await fetch('/api/fhir/Patient?includeVoided=true&limit=500&offset=0', {
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error(`Failed to load voided patients (${response.status}).`);
            }

            const payload = await response.json();
            const rows = Array.isArray(payload?.data) ? payload.data : [];
            const onlyVoided = rows.filter((row: VoidedPatientRow) => row.active === false);
            setVoidedPatients(onlyVoided);
        } catch (loadError) {
            setError(loadError instanceof Error ? loadError.message : 'Failed to load voided patients.');
        } finally {
            setIsLoading(false);
        }
    }, []);

    React.useEffect(() => {
        void loadVoidedPatients();
    }, [loadVoidedPatients]);

    const restorePatient = async (patientId: string) => {
        setRestoringId(patientId);
        setError(null);

        try {
            const response = await fetch(`/api/fhir/Patient/${encodeURIComponent(patientId)}/unvoid`, {
                method: 'POST',
                credentials: 'include',
            });

            if (!response.ok) {
                let message = `Failed to restore patient (${response.status}).`;
                try {
                    const payload = await response.json();
                    if (payload?.error) {
                        message = payload.error;
                    }
                } catch {
                    // Ignore non-JSON errors.
                }
                throw new Error(message);
            }

            setVoidedPatients((prev) => prev.filter((row) => row.id !== patientId));
            setPatientPendingRestore(null);
        } catch (restoreError) {
            setError(restoreError instanceof Error ? restoreError.message : 'Failed to restore patient.');
        } finally {
            setRestoringId(null);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
                <div className="text-sm font-semibold text-slate-500">Voided Patients</div>
                <button
                    type="button"
                    onClick={() => {
                        void loadVoidedPatients();
                    }}
                    className="btn-secondary"
                >
                    Refresh
                </button>
            </div>

            {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 flex items-center gap-2">
                    <AlertCircle size={14} /> {error}
                </div>
            )}

            {isLoading ? (
                <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-6 text-center text-xs font-semibold text-slate-500">
                    Loading voided patients...
                </div>
            ) : voidedPatients.length === 0 ? (
                <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-6 text-center text-xs font-semibold text-slate-500">
                    No voided patient records.
                </div>
            ) : (
                <div className="space-y-2">
                    {voidedPatients.map((row) => (
                        <div key={row.id} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="text-sm font-black text-slate-800 truncate">{row.fullName}</div>
                                <div className="text-xs font-medium text-slate-500 truncate">
                                    {row.patientNumber || row.id}
                                </div>
                            </div>

                            <button
                                type="button"
                                disabled={restoringId === row.id}
                                onClick={() => {
                                    setPatientPendingRestore(row);
                                }}
                                className="btn-primary bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                <RotateCcw size={12} /> {restoringId === row.id ? 'Restoring...' : 'Restore'}
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {patientPendingRestore ? (
                <AppDialog
                    title="Restore voided patient"
                    description={`Restore ${patientPendingRestore.fullName} and reactivate the OpenMRS patient record.`}
                    onClose={() => {
                        if (!restoringId) {
                            setPatientPendingRestore(null);
                        }
                    }}
                    footer={
                        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                            <button
                                type="button"
                                onClick={() => setPatientPendingRestore(null)}
                                className="btn-secondary"
                                disabled={Boolean(restoringId)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => void restorePatient(patientPendingRestore.id)}
                                className="btn-primary bg-emerald-600 hover:bg-emerald-700"
                                disabled={Boolean(restoringId)}
                            >
                                {restoringId ? 'Restoring...' : 'Restore patient'}
                            </button>
                        </div>
                    }
                >
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                        This patient will become active again and return to the normal registry.
                    </div>
                </AppDialog>
            ) : null}
        </div>
    );
};

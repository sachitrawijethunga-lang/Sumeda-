import React from 'react';
import { RotateCcw, AlertCircle } from 'lucide-react';
import { Patient } from '../types';

type VoidedPatientRow = Patient & {
    openmrsUuid?: string;
};

export const VoidedPatientsManager: React.FC = () => {
    const [voidedPatients, setVoidedPatients] = React.useState<VoidedPatientRow[]>([]);
    const [isLoading, setIsLoading] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [restoringId, setRestoringId] = React.useState<string | null>(null);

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

    const restorePatient = async (patientId: string, fullName: string) => {
        const confirmed = window.confirm(`Restore patient ${fullName}? This will reactivate the OpenMRS patient record.`);
        if (!confirmed) {
            return;
        }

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
        } catch (restoreError) {
            setError(restoreError instanceof Error ? restoreError.message : 'Failed to restore patient.');
        } finally {
            setRestoringId(null);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Voided Patients</div>
                <button
                    type="button"
                    onClick={() => {
                        void loadVoidedPatients();
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-600 hover:bg-slate-50"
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
                                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider truncate">
                                    {row.patientNumber || row.id}
                                </div>
                            </div>

                            <button
                                type="button"
                                disabled={restoringId === row.id}
                                onClick={() => {
                                    void restorePatient(row.id, row.fullName);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                <RotateCcw size={12} /> {restoringId === row.id ? 'Restoring...' : 'Restore'}
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

import { useState, useEffect } from 'react';
import { Visit, VisitStatus, InvestigationResult } from '../types';
import { dispatchSessionExpired } from '../utils/authEvents';

type ApiValidationDetail = {
    field?: string;
    message?: string;
};

type ApiErrorWithDetails = Error & {
    details?: ApiValidationDetail[];
    status?: number;
};

export const useVisits = (isAuthenticated: boolean, refreshToken: number = 0) => {
    const [visits, setVisits] = useState<Visit[]>([]);

    useEffect(() => {
        if (!isAuthenticated) {
            setVisits([]);
            return;
        }

        let isMounted = true;
        let authFailed = false;

        const fetchVisits = async () => {
            if (authFailed) {
                return;
            }

            try {
                const response = await fetch('/api/fhir/Encounter', {
                    credentials: 'include'
                });
                if (response.status === 401) {
                    authFailed = true;
                    if (isMounted) {
                        setVisits([]);
                    }
                    dispatchSessionExpired({ message: 'Your session expired while loading encounters. Please sign in again.' });
                    return;
                }
                if (!response.ok) {
                    throw new Error(`Failed to load encounters (${response.status}).`);
                }

                const data = await response.json();
                if (isMounted) {
                    setVisits(prevVisits => {
                        const newVisits = Array.isArray(data) ? (data as Visit[]) : [];
                        // 🛑 THE FIX: SMART POLLING
                        // Only trigger a massive app re-render if the queue ACTUALLY changed.
                        // If it's identical, return the exact same memory reference.
                        if (JSON.stringify(prevVisits) === JSON.stringify(newVisits)) {
                            return prevVisits; 
                        }
                        return newVisits;
                    });
                }
            } catch (error) {
                console.error('Encounter fetch failed:', error);
            }
        };

        fetchVisits();

        const interval = setInterval(fetchVisits, 15000);

        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, [isAuthenticated, refreshToken]);

    const addVisit = async (newVisit: Visit): Promise<Visit> => {
        const response = await fetch('/api/fhir/Encounter', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(newVisit)
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while creating an encounter. Please sign in again.' });
            }
            let message = `Failed to create encounter (${response.status}).`;
            let details: ApiValidationDetail[] | undefined;
            try {
                const payload = await response.json();
                if (payload?.error) {
                    message = payload.error;
                }
                if (Array.isArray(payload?.details)) {
                    details = payload.details;
                }
            } catch {
                // Ignore JSON parse failures for non-JSON responses.
            }
            const error = new Error(message) as ApiErrorWithDetails;
            error.details = details;
            throw error;
        }

        const created = (await response.json()) as Visit;
        setVisits(prev => [created, ...prev]);
        return created;
    };

    const updateVisit = async (visitId: string, update: Partial<Visit>): Promise<Visit> => {
        const response = await fetch(`/api/fhir/Encounter/${visitId}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(update)
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while updating an encounter. Please sign in again.' });
            }
            let message = `Failed to update encounter (${response.status}).`;
            let details: ApiValidationDetail[] | undefined;
            try {
                const payload = await response.json();
                if (payload?.error) {
                    message = payload.error;
                }
                if (Array.isArray(payload?.details)) {
                    details = payload.details;
                    const firstDetail = details[0];
                    if (firstDetail?.field && firstDetail?.message) {
                        message = `${message}: ${firstDetail.field} ${firstDetail.message}`;
                    }
                }
            } catch {
                // Ignore JSON parse failures for non-JSON responses.
            }
            const error = new Error(message) as ApiErrorWithDetails;
            error.details = details;
            error.status = response.status;
            throw error;
        }

        const updated = (await response.json()) as Visit;
        setVisits(prev => prev.map(v => (v.id === visitId ? updated : v)));
        return updated;
    };

    const saveStandaloneInvestigations = async (patientId: string, results: InvestigationResult[]) => {
        const newVisit: Visit = {
            id: `v-lab-${Date.now()}`,
            patientId,
            date: new Date().toISOString(),
            visitType: 'Lab Results Only',
            status: VisitStatus.DOCTOR_COMPLETED,
            investigationResults: results,
            assignedDoctorName: 'Lab Technician / Nurse'
        };

        const response = await fetch('/api/fhir/Encounter', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(newVisit)
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while saving investigations. Please sign in again.' });
            }
            let message = `Failed to save standalone investigations (${response.status}).`;
            try {
                const payload = await response.json();
                if (payload?.error) {
                    message = payload.error;
                }
            } catch {
                // Ignore JSON parse failures for non-JSON responses.
            }
            throw new Error(message);
        }

        const created = (await response.json()) as Visit;
        setVisits(prev => [created, ...prev]);
    };

    return {
        visits,
        setVisits,
        addVisit,
        updateVisit,
        saveStandaloneInvestigations
    };
};

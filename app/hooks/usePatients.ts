import { useState, useEffect, useCallback, useRef } from 'react';
import { Patient } from '../types';
import { dispatchSessionExpired } from '../utils/authEvents';

type ApiValidationDetail = {
    field?: string;
    message?: string;
};

type ApiErrorWithDetails = Error & {
    details?: ApiValidationDetail[];
};

type PatientCreateInput = Partial<Patient> & {
    fullName: string;
    dob: string;
    sex: 'Male' | 'Female';
    contactNumber: string;
};

type PatientPatchInput = Partial<Patient> & {
    id: string;
};

const toPatientPatchPayload = (patient: PatientPatchInput) => {
    const payload: Record<string, unknown> = {};

    const putIfNonEmpty = (key: string, value?: string | null) => {
        if (typeof value !== 'string') {
            return;
        }
        const normalized = value.trim();
        if (normalized.length > 0) {
            payload[key] = normalized;
        }
    };

    putIfNonEmpty('fullName', patient.fullName);
    putIfNonEmpty('title', patient.title);
    putIfNonEmpty('email', patient.email);
    putIfNonEmpty('nic', patient.nic);
    putIfNonEmpty('dob', patient.dob);
    putIfNonEmpty('sex', patient.sex);
    putIfNonEmpty('contactNumber', patient.contactNumber);
    putIfNonEmpty('address', patient.address);
    putIfNonEmpty('bloodGroup', patient.bloodGroup);
    putIfNonEmpty('occupation', patient.occupation);
    putIfNonEmpty('existingRegNo', patient.existingRegNo);

    if (Array.isArray(patient.allergies)) {
        payload.allergies = patient.allergies;
    }
    if (Array.isArray(patient.familyHistory)) {
        payload.familyHistory = patient.familyHistory;
    }
    if (Array.isArray(patient.chronicConditions)) {
        payload.chronicConditions = patient.chronicConditions;
    }
    if (Array.isArray(patient.regularMeds)) {
        payload.regularMeds = patient.regularMeds;
    }

    return payload;
};

const toPatientCreatePayload = (patient: PatientCreateInput) => ({
    title: patient.title,
    fullName: patient.fullName,
    email: patient.email,
    nic: patient.nic,
    dob: patient.dob,
    sex: patient.sex,
    contactNumber: patient.contactNumber,
    address: patient.address,
    existingRegNo: patient.existingRegNo,
    bloodGroup: patient.bloodGroup,
    occupation: patient.occupation,
    allergies: Array.isArray(patient.allergies) ? patient.allergies : [],
    familyHistory: Array.isArray(patient.familyHistory) ? patient.familyHistory : [],
    chronicConditions: Array.isArray(patient.chronicConditions) ? patient.chronicConditions : [],
    regularMeds: Array.isArray(patient.regularMeds) ? patient.regularMeds : [],
});

export const usePatients = (isAuthenticated: boolean, refreshToken: number = 0) => {
    const [patients, setPatients] = useState<Patient[]>([]);
    const [isLoadingPatients, setIsLoadingPatients] = useState(false);
    const [hasMorePatients, setHasMorePatients] = useState(false);
    const offsetRef = useRef(0);
    const isLoadingRef = useRef(false);
    const pageSize = 100;

    const fetchPatientsPage = useCallback(async (reset = false) => {
        if (!isAuthenticated) {
            return;
        }

        if (isLoadingRef.current && !reset) {
            return;
        }

        const nextOffset = reset ? 0 : offsetRef.current;

        isLoadingRef.current = true;
        setIsLoadingPatients(true);

        try {
            const response = await fetch(`/api/fhir/Patient?limit=${pageSize}&offset=${nextOffset}&includeVoided=false`, {
                credentials: 'include'
            });
            if (response.status === 401) {
                setPatients([]);
                setHasMorePatients(false);
                dispatchSessionExpired({ message: 'Your session expired while loading patients. Please sign in again.' });
                return;
            }
            if (!response.ok) {
                throw new Error(`Failed to load patients (${response.status}).`);
            }

            const data = await response.json();
            const batch = Array.isArray(data?.data) ? (data.data as Patient[]) : [];
            const nextHasMore = Boolean(data?.pagination?.hasMore) && batch.length > 0;

            offsetRef.current = nextOffset + batch.length;
            setHasMorePatients(nextHasMore);

            if (reset) {
                setPatients(batch);
            } else {
                setPatients((prev) => {
                    const byId = new Map<string, Patient>();
                    for (const row of prev) {
                        byId.set(row.id, row);
                    }
                    for (const row of batch) {
                        byId.set(row.id, row);
                    }
                    return Array.from(byId.values());
                });
            }
        } catch (error) {
            console.error('Patient fetch failed:', error);
        } finally {
            isLoadingRef.current = false;
            setIsLoadingPatients(false);
        }
    }, [isAuthenticated]);

    useEffect(() => {
        if (!isAuthenticated) {
            setPatients([]);
            setHasMorePatients(false);
            setIsLoadingPatients(false);
            offsetRef.current = 0;
            isLoadingRef.current = false;
            return;
        }

        void fetchPatientsPage(true);
    }, [isAuthenticated, refreshToken, fetchPatientsPage]);

    const loadMorePatients = useCallback(async () => {
        if (!isAuthenticated || isLoadingPatients || !hasMorePatients) {
            return;
        }

        await fetchPatientsPage(false);
    }, [isAuthenticated, isLoadingPatients, hasMorePatients, fetchPatientsPage]);

    const addPatient = async (newPatient: PatientCreateInput): Promise<Patient> => {
        const response = await fetch('/api/patients', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(toPatientCreatePayload(newPatient))
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while creating a patient. Please sign in again.' });
            }
            let message = `Failed to create patient (${response.status}).`;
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
                // Ignore JSON parse failures for non-JSON error responses.
            }
            const error = new Error(message) as ApiErrorWithDetails;
            error.details = details;
            throw error;
        }

        const payload = await response.json();
        const created = {
            ...payload,
            id: payload?.id || payload?.uuid,
        } as Patient;

        if (!created.id) {
            throw new Error('Patient was created but no OpenMRS UUID was returned.');
        }

        setPatients(prev => [created, ...prev]);
        return created;
    };

    const updatePatient = async (updatedPatient: PatientPatchInput) => {
        const response = await fetch(`/api/patients/${updatedPatient.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(toPatientPatchPayload(updatedPatient))
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while updating a patient. Please sign in again.' });
            }
            let message = `Failed to update patient (${response.status}).`;
            let details: ApiValidationDetail[] | undefined;
            try {
                const payload = await response.json();
                if (payload?.error) {
                    message = payload.error;
                }
                if (Array.isArray(payload?.details)) {
                    details = payload.details;
                    const detailText = payload.details
                        .map((detail: ApiValidationDetail) => {
                            const field = typeof detail?.field === 'string' ? detail.field : 'field';
                            const issue = typeof detail?.message === 'string' ? detail.message : 'Invalid value';
                            return `${field}: ${issue}`;
                        })
                        .slice(0, 4)
                        .join('; ');
                    if (detailText) {
                        message = `${message} ${detailText}`;
                    }
                }
            } catch {
                // Ignore JSON parse failures for non-JSON error responses.
            }
            const error = new Error(message) as ApiErrorWithDetails;
            error.details = details;
            throw error;
        }

        const updated = (await response.json()) as Patient;
        setPatients(prev => prev.map(patient => (patient.id === updated.id ? updated : patient)));
    };

    const removePatient = async (patientId: string, reason: string) => {
        const normalizedReason = reason.trim();
        if (!normalizedReason) {
            throw new Error('A reason is required to void a patient record.');
        }

        const query = new URLSearchParams({ reason: normalizedReason });
        const response = await fetch(`/api/patients/${patientId}?${query.toString()}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({ reason: normalizedReason })
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while voiding a patient. Please sign in again.' });
            }
            let message = `Failed to void patient (${response.status}).`;
            try {
                const payload = await response.json();
                if (payload?.error) {
                    message = payload.error;
                }
            } catch {
                // Ignore parse failures.
            }
            throw new Error(message);
        }

        setPatients(prev => prev.filter(patient => patient.id !== patientId));
    };

    return {
        patients,
        setPatients,
        isLoadingPatients,
        hasMorePatients,
        loadMorePatients,
        addPatient,
        updatePatient,
        removePatient,
    };
};

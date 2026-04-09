
import { useState, useEffect, useMemo } from 'react';
import { 
    Role, Patient, Visit, ViewState, VisitStatus, Medication, 
    Prescription, Appointment, AppointmentStatus, DoctorSchedule, InvestigationResult 
} from '../types';
import { usePatients } from './usePatients';
import { useVisits } from './useVisits';
import { useAppointments } from './useAppointments';
import { useAdmin } from './useAdmin';
import { useDoctors } from './useDoctors';
import { dispatchSessionExpired } from '../utils/authEvents';
import { buildMedicationDispensePlan } from '../lib/medication-inventory';

const toMedicationDate = (value?: string | null) => {
    if (!value) {
        return '';
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().split('T')[0];
};

const mapInventorySnapshotToMedications = (payload: any): Medication[] => {
    const items = Array.isArray(payload?.data) ? payload.data : [];
    const rows: Medication[] = [];

    for (const item of items) {
        const lots = Array.isArray(item?.lots) ? item.lots : [];

        if (lots.length > 0) {
            for (const lot of lots) {
                rows.push({
                    id: `${item.id}:${lot.batchNumber || 'UNSPECIFIED'}:${lot.expiryDate || 'na'}`,
                    name: item.genericName || '',
                    brand: lot.brand || item.brand || '',
                    form: lot.form || item.form || 'Unit',
                    strength: lot.strength || item.strength || '',
                    stockQuantity: Number(lot.remainingQty || 0),
                    purchasePrice: Number((lot.purchasePrice ?? item.purchasePrice ?? item.unitCost) || 0),
                    sellingPrice: Number((lot.sellingPrice ?? item.sellingPrice ?? item.unitCost) || 0),
                    expiryDate: toMedicationDate(lot.expiryDate),
                    active: item.isActive !== false && lot.isBatchActive !== false,
                    batchId: lot.batchNumber || 'UNSPECIFIED',
                });
            }
            continue;
        }

        rows.push({
            id: item.id,
            name: item.genericName || '',
            brand: item.brand || '',
            form: item.form || 'Unit',
            strength: item.strength || '',
            stockQuantity: Number(item.currentStock || 0),
            purchasePrice: Number((item.purchasePrice ?? item.unitCost) || 0),
            sellingPrice: Number((item.sellingPrice ?? item.unitCost) || 0),
            expiryDate: '',
            active: item.isActive !== false,
        });
    }

    return rows;
};

const sanitizeInvestigationResults = (results?: InvestigationResult[]): InvestigationResult[] | undefined => {
    if (!Array.isArray(results)) {
        return undefined;
    }

    const cleaned = results
        .map((entry) => {
            const testName = (entry?.testName || '').trim();
            if (!testName) {
                return null;
            }

            const value = typeof entry.value === 'string' ? entry.value.trim() : entry.value;
            const unit = typeof entry.unit === 'string' ? entry.unit.trim() : entry.unit;
            const referenceRange = typeof entry.referenceRange === 'string' ? entry.referenceRange.trim() : entry.referenceRange;
            const date = typeof entry.date === 'string' ? entry.date.trim() : entry.date;

            return {
                ...entry,
                testName,
                value: value ? value : undefined,
                unit: unit ? unit : undefined,
                referenceRange: referenceRange ? referenceRange : undefined,
                date: date ? date : undefined,
            } as InvestigationResult;
        })
        .filter((entry): entry is InvestigationResult => Boolean(entry));

    return cleaned.length > 0 ? cleaned : undefined;
};

const sanitizeVisitUpdate = (visitUpdate: Partial<Visit>): Partial<Visit> => {
    const sanitized: Partial<Visit> = {
        ...visitUpdate,
    };

    sanitized.investigationResults = sanitizeInvestigationResults(visitUpdate.investigationResults);

    return sanitized;
};

export const useEMRState = () => {
    const VIEW_STORAGE_KEY = 'emrflex.currentView';
    const STAFF_PERSISTED_VIEWS: ViewState[] = [
        'DASHBOARD',
        'PATIENT_LIST',
        'REGISTER_PATIENT',
        'ADMIN_REPORTS',
        'DISPENSING',
        'STOCK_MANAGEMENT',
        'ADMIN_CONFIG',
        'CERTIFICATES_REFERRALS',
        'APPOINTMENT_MANAGER',
        'SCHEDULE_MANAGER'
    ];

    const [currentUser, setCurrentUser] = useState<any>(null);
    const [userRole, setUserRole] = useState<Role | null>(null);
    const [currentView, setCurrentView] = useState<ViewState>('LOGIN');
    const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
    const [activeVisitId, setActiveVisitId] = useState<string | null>(null);
    const [drugStocks, setDrugStocksState] = useState<Medication[]>([]);
    const [loggedInPatientId, setLoggedInPatientId] = useState<string | null>(null);
    const [isAuthReady, setIsAuthReady] = useState(false);

    useEffect(() => {
        let isMounted = true;

        const bootstrapAuth = async () => {
            try {
                // Try to fetch current user from session (HTTP-only cookie)
                const response = await fetch('/api/auth/me', {
                    credentials: 'include'
                });

                if (!response.ok) {
                    // Not authenticated is expected on first load until login.
                    if (response.status === 401) {
                        if (isMounted) {
                            setCurrentUser(null);
                            setUserRole(null);
                            setLoggedInPatientId(null);
                            setCurrentView('LOGIN');
                        }
                        return;
                    }

                    throw new Error(`Session validation failed (${response.status})`);
                }

                const payload = await response.json();
                const user = payload?.user;
                if (!user) {
                    throw new Error('Invalid auth session response');
                }

                if (!isMounted) {
                    return;
                }

                setCurrentUser(user);
                setUserRole(user.role as Role);
                setLoggedInPatientId(user.patientId || null);

                let restoredView: ViewState = user.role === Role.PATIENT ? 'PATIENT_PORTAL' : 'DASHBOARD';
                if (user.role !== Role.PATIENT && typeof window !== 'undefined') {
                    const savedView = window.localStorage.getItem(VIEW_STORAGE_KEY) as ViewState | null;
                    if (savedView && STAFF_PERSISTED_VIEWS.includes(savedView)) {
                        restoredView = savedView;
                    }
                }
                setCurrentView(restoredView);
            } catch (error) {
                console.error('Auth bootstrap failed:', error);
                if (isMounted) {
                    setCurrentUser(null);
                    setUserRole(null);
                    setLoggedInPatientId(null);
                    setCurrentView('LOGIN');
                }
            } finally {
                if (isMounted) {
                    setIsAuthReady(true);
                }
            }
        };

        bootstrapAuth();

        return () => {
            isMounted = false;
        };
    }, []);

    const setDrugStocks = async (newStocks: Medication[] | ((prev: Medication[]) => Medication[])) => {
        const currentStocks = Array.isArray(drugStocks) ? drugStocks : [];
        const resolvedStocks = typeof newStocks === 'function' ? newStocks(currentStocks) : newStocks;

        const syncPayload: Array<Record<string, unknown>> = resolvedStocks.map((item) => {
            const asAny = item as Medication & { reason?: string };
            const reasonFromUi = typeof asAny.stockReason === 'string' ? asAny.stockReason.trim() : '';
            const { stockReason, reason: _reasonFromState, ...rest } = asAny;

            return {
                ...rest,
                reason: reasonFromUi || undefined,
            };
        });

        setDrugStocksState(
            resolvedStocks.map((item) => {
                const { stockActionHint, stockReason, ...rest } = item;
                return rest;
            })
        );

        // Keep UI responsive even if sync fails; backend errors are surfaced in console.
        try {
            const response = await fetch('/api/fhir/MedicationInventory/sync', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify(syncPayload)
            });

            if (!response.ok) {
                throw new Error(`Failed to sync medication inventory (${response.status})`);
            }
        } catch (error) {
            console.error('Failed to sync medication inventory:', error);
        }
    };

    const isAuthenticated = !!currentUser;
    const { patients, setPatients, isLoadingPatients, hasMorePatients, loadMorePatients, addPatient, updatePatient, removePatient } = usePatients(isAuthenticated);
    const { visits, setVisits, addVisit, updateVisit, saveStandaloneInvestigations } = useVisits(isAuthenticated);
    const { appointments, setAppointments, requestAppointment, updateAppointmentStatus, addWalkIn, updateAppointmentQueueEvent } = useAppointments(isAuthenticated);
    const { doctors } = useDoctors(isAuthenticated && userRole !== Role.PATIENT, userRole === Role.ADMIN);
    const { adminConfig, setAdminConfig, doctorSchedules, setDoctorSchedules } = useAdmin(
        isAuthenticated,
        doctors,
        userRole === Role.ADMIN,
        userRole !== Role.PATIENT
    );

    const activePatientIds = useMemo(
        () => new Set((patients || []).filter((patient) => patient.active !== false).map((patient) => patient.id)),
        [patients]
    );

    const visibleVisits = useMemo(
        () => (visits || []).filter((visit) => activePatientIds.has(visit.patientId)),
        [visits, activePatientIds]
    );

    const visibleAppointments = useMemo(
        () => (appointments || []).filter((appointment) => activePatientIds.has(appointment.patientId)),
        [appointments, activePatientIds]
    );

    useEffect(() => {
        if (!isAuthReady || !currentUser || userRole === Role.PATIENT) return;

        let isMounted = true;

        const loadInventory = async () => {
            try {
                const response = await fetch('/api/inventory?includeInactive=true', {
                    credentials: 'include'
                });

                if (!response.ok) {
                    throw new Error(`Failed to load medication inventory (${response.status})`);
                }

                const inventory = await response.json();
                const mapped = mapInventorySnapshotToMedications(inventory);

                if (isMounted) {
                    await setDrugStocks(mapped);
                }
            } catch (error) {
                console.error('Failed to load medication inventory:', error);
                if (isMounted) {
                    setDrugStocksState([]);
                }
            }
        };

        loadInventory();

        return () => {
            isMounted = false;
        };
    }, [isAuthReady, currentUser, userRole]);

    useEffect(() => {
        if (!isAuthReady || !userRole || currentView === 'LOGIN' || typeof window === 'undefined') {
            return;
        }

        if (userRole === Role.PATIENT) {
            window.localStorage.setItem(VIEW_STORAGE_KEY, 'PATIENT_PORTAL');
            return;
        }

        if (STAFF_PERSISTED_VIEWS.includes(currentView)) {
            window.localStorage.setItem(VIEW_STORAGE_KEY, currentView);
        }
    }, [isAuthReady, userRole, currentView]);

    useEffect(() => {
        if (!isAuthReady || userRole !== Role.PATIENT) {
            return;
        }

        const targetPatientId = currentUser?.patientId as string | undefined;
        if (!targetPatientId) {
            return;
        }

        if (patients.some((patient) => patient.id === targetPatientId)) {
            return;
        }

        let active = true;

        const fetchLoggedInPatient = async () => {
            try {
                const response = await fetch(`/api/fhir/Patient/${encodeURIComponent(targetPatientId)}`, {
                    credentials: 'include',
                });

                if (!response.ok) {
                    return;
                }

                const payload = await response.json();
                if (!active || !payload?.id) {
                    return;
                }

                setPatients((prev) => {
                    const exists = prev.some((item) => item.id === payload.id);
                    if (exists) {
                        return prev.map((item) => (item.id === payload.id ? payload : item));
                    }
                    return [payload, ...prev];
                });
            } catch {
                // Keep existing behavior when profile fetch fails.
            }
        };

        void fetchLoggedInPatient();

        return () => {
            active = false;
        };
    }, [isAuthReady, userRole, currentUser, patients, setPatients]);

    const activeVisit = visibleVisits.find(v => v.id === activeVisitId) || null;
    const toCanonicalVisitStatus = (status?: string | null): VisitStatus | undefined => {
        const normalized = (status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
        if (normalized === 'pending') return VisitStatus.PENDING;
        if (normalized === 'nurse completed') return VisitStatus.NURSE_COMPLETED;
        if (normalized === 'doctor completed') return VisitStatus.DOCTOR_COMPLETED;
        if (normalized === 'dispensed') return VisitStatus.DISPENSED;
        if (normalized === 'locked') return VisitStatus.LOCKED;
        return undefined;
    };
    const normalizeDoctorKey = (name?: string | null) => (name || '')
        .trim()
        .toLowerCase()
        .replace(/\b(dr|doctor|prof|mr|mrs|ms|miss)\.?\s+/g, '')
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const isUuidLike = (value?: string | null) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test((value || '').trim());
    const findSameDayEncounter = (patientId: string, dateIso: string) => {
        if (!activePatientIds.has(patientId)) {
            return undefined;
        }

        return visits.find(v => {
            const visitDate = (v.date || '').split('T')[0];
            if (v.patientId !== patientId || visitDate !== dateIso) {
                return false;
            }

            const status = toCanonicalVisitStatus(v.status);
            return (
                status === VisitStatus.PENDING ||
                status === VisitStatus.NURSE_COMPLETED ||
                status === VisitStatus.DOCTOR_COMPLETED ||
                status === VisitStatus.DISPENSED ||
                status === VisitStatus.LOCKED
            );
        });
    };

    const handleLogin = (role: Role, patientId?: string, user?: any) => {
        const resolvedUser = user || { role, patientId };
        setCurrentUser(resolvedUser);

        setUserRole(role);
        if (role === Role.PATIENT) {
            const resolvedPatientId = (user?.patientId as string | undefined) || patientId;
            if (resolvedPatientId) {
                setLoggedInPatientId(resolvedPatientId);
                setCurrentView('PATIENT_PORTAL');
            } else {
                // If patient logs in but has no linked patient record yet, we could show a message or a specific view.
                // For now, let's just set them to PATIENT_PORTAL, which might need to handle the null loggedInPatientId case.
                setLoggedInPatientId(null);
                setCurrentView('PATIENT_PORTAL');
            }
        } else {
            setCurrentView('DASHBOARD');
        }
    };

    const handleLogout = async () => {
        try {
            // Call logout API to clear the HTTP-only cookie
            await fetch('/api/auth/logout', {
                method: 'POST',
                credentials: 'include'
            });
        } catch (error) {
            console.error('Logout API call failed:', error);
        }
        
        // Clear any local state
        setCurrentUser(null);
        setUserRole(null);
        setCurrentView('LOGIN');
        setSelectedPatient(null);
        setActiveVisitId(null);
        setLoggedInPatientId(null);
        if (typeof window !== 'undefined') {
            window.localStorage.removeItem(VIEW_STORAGE_KEY);
        }
    };

    const handleUpdateAptStatus = async (aptId: string, status: AppointmentStatus) => {
        const apt = appointments.find(a => a.id === aptId);
        if (!apt) return;

        if (status === AppointmentStatus.CONFIRMED && apt.status !== AppointmentStatus.CONFIRMED) {
            const today = new Date().toISOString().split('T')[0];
            const existingEncounter = findSameDayEncounter(apt.patientId, today);
            if (existingEncounter) {
                const assignedDoctor = (existingEncounter.assignedDoctorName || '').trim();
                const doctorSuffix = assignedDoctor ? ` to ${assignedDoctor}` : '';
                throw new Error(`Patient is already in today's queue/encounter${doctorSuffix}. Complete or close the existing encounter before adding again.`);
            }
        }

        if (status === AppointmentStatus.ARRIVED && apt.status !== AppointmentStatus.ARRIVED) {
            const today = new Date().toISOString().split('T')[0];

            const patient = patients.find(p => p.id === apt.patientId);
            if (patient) {
                const newVisitDraft: Visit = { 
                    id: `v-${apt.patientId}-${Date.now()}`, 
                    patientId: apt.patientId, 
                    date: new Date().toISOString(), 
                    visitType: apt.isWalkIn ? 'Walk-in' : 'Appointment', 
                    status: VisitStatus.PENDING,
                    assignedDoctorName: apt.doctorName || '',
                    assignedDoctorId: isUuidLike(apt.practitionerRoleId) ? (apt.practitionerRoleId as string) : '',
                    queueNumber: apt.queueNumber
                };
                try {
                    await addVisit(newVisitDraft);
                } catch (error) {
                    console.error('Failed to create arrived appointment encounter:', error);
                    throw new Error('Could not move appointment to queue. Please retry.');
                }
            }
        }

        await updateAppointmentStatus(aptId, status);
    };

    const handleAppointmentQueueEvent = async (aptId: string, event: string, details?: Record<string, unknown>) => {
        await updateAppointmentQueueEvent(aptId, event, details);
    };

    const handleAddWalkIn = async (apt: Omit<Appointment, 'id' | 'status' | 'createdAt' | 'queueNumber' | 'isWalkIn'>) => {
        const queueDate = (apt.date || '').split('T')[0] || new Date().toISOString().split('T')[0];
        const existingEncounter = findSameDayEncounter(apt.patientId, queueDate);
        if (existingEncounter) {
            const assignedDoctor = (existingEncounter.assignedDoctorName || '').trim();
            const doctorSuffix = assignedDoctor ? ` to ${assignedDoctor}` : '';
            throw new Error(`Patient is already in today's queue/encounter${doctorSuffix}. Complete or close the existing encounter before adding again.`);
        }

        await addWalkIn(apt);
    };

    const handleRegisterPatient = async (
        newPatient: Partial<Patient> & { fullName: string; dob: string; sex: 'Male' | 'Female'; contactNumber: string }
    ) => {
        const createdPatient = await addPatient(newPatient);
        
        if (userRole === Role.PATIENT) {
            setLoggedInPatientId(createdPatient.id);
            setCurrentView('PATIENT_PORTAL');
            return;
        }

        if (userRole === Role.ADMIN) {
            setCurrentView('DASHBOARD');
            return;
        }

        const isDoctor = userRole === Role.DOCTOR;
        const currentDoctorName = (currentUser?.name || '').trim();
        const visitDraft: Visit = {
            id: `v-${createdPatient.id}-${Date.now()}`,
            patientId: createdPatient.id,
            date: new Date().toISOString(),
            visitType: 'Initial Consult',
            status: isDoctor ? VisitStatus.NURSE_COMPLETED : VisitStatus.PENDING,
            assignedDoctorName: isDoctor ? (currentDoctorName || 'Medical Physician') : '',
            assignedDoctorId: isDoctor ? (currentUser?.practitionerId || '') : '',
        };
        const createdVisit = await addVisit(visitDraft);
        setSelectedPatient(createdPatient);
        setActiveVisitId(createdVisit.id);
        setCurrentView(isDoctor ? 'DOCTOR_CONSULT' : 'NURSE_ENTRY');
    };

    const handleUpdatePatient = async (updatedPatient: Patient) => {
        await updatePatient(updatedPatient);
        if (userRole === Role.PATIENT) {
            setCurrentView('PATIENT_PORTAL');
            return;
        }

        setCurrentView('PATIENT_LIST');
    };

    const handleResetPassword = async (payload: { currentPassword: string; newPassword: string; confirmPassword: string }) => {
        const response = await fetch('/api/auth/reset-password', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(payload),
        });

        if (response.status === 401) {
            dispatchSessionExpired({ message: 'Your session expired while resetting your password. Please sign in again.' });
        }

        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
            const details = Array.isArray((body as any)?.details) ? (body as any).details : [];
            const firstDetail = details[0]?.message;
            throw new Error(firstDetail || (body as any)?.error || `Password reset failed (${response.status})`);
        }
    };

    const handleEditPatient = (pat: Patient) => {
        setSelectedPatient(pat);
        setCurrentView('EDIT_PATIENT');
    };

    const handleDeletePatient = async (patientId: string, reason: string) => {
        await removePatient(patientId, reason);

        if (selectedPatient?.id === patientId) {
            setSelectedPatient(null);
            setActiveVisitId(null);
        }
    };

    const handleNurseSave = async (visitData: Partial<Visit>) => {
        if (activeVisit) {
            try {
                await updateVisit(activeVisit.id, {
                    ...visitData,
                    version: activeVisit.version,
                    status: VisitStatus.NURSE_COMPLETED
                });
            } catch (error: any) {
                console.error('Failed to save triage:', error);
                alert(error?.message || 'Could not save triage data.');
                return;
            }
        }
        setCurrentView('DASHBOARD');
    };

    const handleDoctorComplete = async (visitUpdate: Partial<Visit>) => {
        const sanitizedVisitUpdate = sanitizeVisitUpdate(visitUpdate);
        const persistentData = visitUpdate.medicalHistory;
        if (selectedPatient) {
            try {
                await updatePatient({
                    id: selectedPatient.id,
                    allergies: persistentData?.allergies || [],
                    familyHistory: persistentData?.familyHistory || [],
                    chronicConditions: persistentData?.chronicConditions || [],
                    regularMeds: persistentData?.regularMeds || []
                });
            } catch (error: any) {
                console.error('Failed to update patient longitudinal history:', error);
                throw new Error(error?.message || 'Could not update patient history.');
            }
        }

        if (activeVisit) {
            try {
                await updateVisit(activeVisit.id, { 
                    ...sanitizedVisitUpdate,
                    version: activeVisit.version,
                    status: VisitStatus.DOCTOR_COMPLETED 
                });
            } catch (error: any) {
                console.error('Failed to finalize doctor consultation:', error);
                throw new Error(error?.message || 'Could not finalize consultation.');
            }
        }

        setCurrentView('DASHBOARD');
        setSelectedPatient(null);
        setActiveVisitId(null);
    };

    const handleDoctorAutosave = async (visitUpdate: Partial<Visit>) => {
        if (!activeVisit) {
            return;
        }

        const sanitizedVisitUpdate = sanitizeVisitUpdate(visitUpdate);

        return updateVisit(activeVisit.id, {
            ...sanitizedVisitUpdate,
            version: visitUpdate.version ?? activeVisit.version,
        });
    };

    const handleDispense = async (visitId: string, prescriptionUpdates: Prescription[]) => {
        const visit = visits.find(v => v.id === visitId);
        if (!visit) {
            throw new Error(`Dispense failed: encounter was not found for visit ${visitId}.`);
        }

        const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

        try {
            let currentDrugStocks = drugStocks;
            try {
                const inventoryResponse = await fetch('/api/inventory?includeInactive=true', {
                    credentials: 'include'
                });
                if (inventoryResponse.ok) {
                    const inventoryPayload = await inventoryResponse.json();
                    currentDrugStocks = mapInventorySnapshotToMedications(inventoryPayload);
                    setDrugStocksState(currentDrugStocks);
                }
            } catch (refreshError) {
                console.error('Failed to load fresh inventory before dispensing:', refreshError);
            }

            for (const rx of prescriptionUpdates) {
                if (rx.isExternalPrescription) {
                    continue;
                }

                let qtyRemaining = Number(rx.qtyDispensed || 0);
                if (!Number.isFinite(qtyRemaining) || qtyRemaining <= 0) {
                    continue;
                }

                const dispensePlan = buildMedicationDispensePlan(
                    currentDrugStocks.map((stock) => ({
                        id: stock.id,
                        medicationCode: stock.name,
                        name: stock.name,
                        strength: stock.strength,
                        form: stock.form,
                        unit: stock.form,
                        batchId: stock.batchId,
                        quantityOnHand: stock.stockQuantity,
                        expiryDate: stock.expiryDate,
                    })),
                    {
                        medicationCode: rx.medicationName,
                        strength: rx.strength,
                        form: rx.form,
                        quantityValue: qtyRemaining,
                    },
                    (value) => value.trim().replace(/\s+/g, ' ')
                );

                if ('error' in dispensePlan) {
                    throw new Error(dispensePlan.error);
                }

                for (const allocation of dispensePlan.allocations) {
                    const batch = currentDrugStocks.find((stock) => stock.id === allocation.inventoryId);
                    if (!batch) {
                        throw new Error(`Stock batch ${allocation.inventoryId} could not be resolved for ${rx.medicationName}.`);
                    }

                    const qtyForBatch = allocation.quantityValue;
                    if (qtyForBatch <= 0) continue;

                    const response = await fetch('/api/fhir/MedicationDispense', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        credentials: 'include',
                        body: JSON.stringify({
                            encounterId: visitId,
                            patientId: visit.patientId,
                            medicationCode: rx.medicationName,
                            quantityValue: qtyForBatch,
                            quantityUnit: rx.form || 'unit',
                            inventoryId: allocation.inventoryId,
                            batchNumber: allocation.batchId,
                            medicationRequestId: rx.id && isUuid(rx.id) ? rx.id : undefined,
                            note: rx.instructions
                        })
                    });

                    if (!response.ok) {
                        let errorMessage = `Dispense API failed with status ${response.status}`;
                        try {
                            const errorPayload = await response.json();
                            if (errorPayload?.error) {
                                errorMessage = errorPayload.error;
                            }
                        } catch {
                            // Ignore JSON parse errors and keep default message.
                        }

                        if (response.status === 409) {
                            throw new Error(`Stock conflict for ${rx.medicationName}: ${errorMessage}`);
                        }

                        throw new Error(errorMessage);
                    }

                    qtyRemaining -= qtyForBatch;
                    currentDrugStocks = currentDrugStocks.map((batchStock) => (
                        batchStock.id === allocation.inventoryId
                            ? { ...batchStock, stockQuantity: Math.max(0, batchStock.stockQuantity - qtyForBatch) }
                            : batchStock
                    ));
                }

                if (qtyRemaining > 0) {
                    throw new Error(`Insufficient stock for ${rx.medicationName}. Remaining qty: ${qtyRemaining}`);
                }
            }
            
            // Refresh drug inventory from backend after successful dispense
            try {
                const response = await fetch('/api/inventory?includeInactive=true', {
                    credentials: 'include'
                });
                if (response.ok) {
                    const inventory = await response.json();
                    const mapped = mapInventorySnapshotToMedications(inventory);
                    setDrugStocksState(mapped);
                }
            } catch (error) {
                console.error('Failed to refresh medication inventory after dispense:', error);
            }

            // Persist dispensed quantities and move the encounter to DISPENSED so all dashboards/queues refresh correctly.
            let updatedVisit: Visit;
            try {
                updatedVisit = await updateVisit(visitId, {
                    prescriptions: prescriptionUpdates,
                    status: VisitStatus.DISPENSED,
                    version: visit.version,
                });
            } catch (error) {
                console.error('Failed to persist dispensed encounter state:', error);
                throw new Error('Medication was dispensed, but encounter status could not be updated. Please refresh and verify.');
            }

            // Mark the linked appointment completed so the patient leaves active waiting metrics.
            try {
                const encounterDate = (updatedVisit.date || '').split('T')[0];
                const linkedAppointment = appointments.find(a =>
                    a.patientId === updatedVisit.patientId &&
                    a.date === encounterDate &&
                    a.status !== AppointmentStatus.CANCELLED &&
                    a.status !== AppointmentStatus.COMPLETED
                );

                if (linkedAppointment) {
                    await updateAppointmentStatus(linkedAppointment.id, AppointmentStatus.COMPLETED);
                }
            } catch (error) {
                console.error('Failed to complete linked appointment after dispensing:', error);
            }
        } catch (error) {
            console.error('MedicationDispense transaction failed:', error);
            throw error;
        }
    };

    const handlePatientSelect = async (pat: Patient, visit?: Visit) => {
        setSelectedPatient(pat);
        if (visit) {
            setActiveVisitId(visit.id);
            const visitStatus = toCanonicalVisitStatus(visit.status);
            if (userRole === Role.ADMIN) {
                setCurrentView('DISPENSING');
                return;
            }
            if (userRole === Role.DOCTOR) {
                setCurrentView('DOCTOR_CONSULT');
            } else {
                if (visitStatus === VisitStatus.DOCTOR_COMPLETED) {
                    setCurrentView('DISPENSING');
                    return;
                }
                if (visitStatus === VisitStatus.PENDING || visitStatus === VisitStatus.NURSE_COMPLETED) {
                    setCurrentView('NURSE_ENTRY');
                } else {
                    setCurrentView('DOCTOR_CONSULT');
                }
            }
        } else {
            if (userRole === Role.ADMIN) {
                return;
            }
            const isDoctor = userRole === Role.DOCTOR;
            const currentDoctorName = (currentUser?.name || '').trim();
            const appointment = [...appointments]
                .filter(a =>
                    a.patientId === pat.id &&
                    (a.status === AppointmentStatus.ARRIVED || a.status === AppointmentStatus.CONFIRMED)
                )
                .sort((a, b) => {
                    const aTs = new Date(a.createdAt || `${a.date}T${a.time || '00:00'}`).getTime();
                    const bTs = new Date(b.createdAt || `${b.date}T${b.time || '00:00'}`).getTime();
                    return bTs - aTs;
                })[0];
            
            const newVisitDraft: Visit = { 
                id: `v-${pat.id}-${Date.now()}`, 
                patientId: pat.id, 
                date: new Date().toISOString(), 
                visitType: appointment?.isWalkIn ? 'Walk-in' : (appointment ? 'Appointment' : 'Follow-up'), 
                status: isDoctor ? VisitStatus.NURSE_COMPLETED : VisitStatus.PENDING,
                assignedDoctorName: appointment?.doctorName || (isDoctor ? (currentDoctorName || 'Medical Physician') : ''),
                assignedDoctorId: isUuidLike(appointment?.practitionerRoleId)
                    ? (appointment?.practitionerRoleId as string)
                    : (isDoctor ? (currentUser?.practitionerId || '') : ''),
                queueNumber: appointment?.queueNumber
            };
            const createdVisit = await addVisit(newVisitDraft);
            setActiveVisitId(createdVisit.id);
            setCurrentView(isDoctor ? 'DOCTOR_CONSULT' : 'NURSE_ENTRY');
        }
    };

    const handleIssueQuickDoc = async (patientId: string, doc: { type: 'certificate' | 'referral', data: any }) => {
        const patient = patients.find(p => p.id === patientId);
        if (!patient) return;

        const newVisit: Visit = {
            id: `v-quick-${Date.now()}`,
            patientId: patient.id,
            date: new Date().toISOString(),
            visitType: 'Quick Document',
            status: VisitStatus.DOCTOR_COMPLETED,
            assignedDoctorName: doc.data.doctorName || 'Doctor',
            medicalCertificate: doc.type === 'certificate' ? doc.data : undefined,
            medicalReferral: doc.type === 'referral' ? doc.data : undefined,
        };
        try {
            await addVisit(newVisit);
        } catch (error: any) {
            console.error('Failed to issue quick document encounter:', error);
            alert(error?.message || 'Could not save quick document.');
        }
    };

    return {
        currentUser,
        userRole, setUserRole,
        isAdmin: userRole === Role.ADMIN,
        canReadConfig: userRole !== Role.PATIENT,
        currentView, setCurrentView,
        patients, setPatients,
        isLoadingPatients,
        hasMorePatients,
        loadMorePatients,
        doctorSchedules, setDoctorSchedules,
        doctors,
        visits: visibleVisits, setVisits,
        appointments: visibleAppointments, setAppointments,
        selectedPatient, setSelectedPatient,
        activeVisit, setActiveVisitId,
        drugStocks, setDrugStocks,
        adminConfig, setAdminConfig,
        loggedInPatientId, setLoggedInPatientId,
        handleLogin, handleLogout,
        isAuthReady,
        handleRequestAppointment: requestAppointment,
        handleAddWalkIn,
        handleUpdateAppointmentStatus: handleUpdateAptStatus,
        handleAppointmentQueueEvent,
        handleRegisterPatient,
        handleUpdatePatient,
        handleResetPassword,
        handleEditPatient,
        handleDeletePatient,
        handleNurseSave, handleDoctorComplete, handleDoctorAutosave,
        handleDispense, handlePatientSelect,
        handleIssueQuickDoc, 
        handleSaveStandaloneInvestigations: saveStandaloneInvestigations,
        handleSaveSchedules: async (s: DoctorSchedule[]) => {
            await setDoctorSchedules(s);
        }
    };
};

import { useState, useEffect } from 'react';
import { Appointment, AppointmentStatus } from '../types';
import { dispatchSessionExpired } from '../utils/authEvents';

type AppointmentApiRecord = {
    id: string;
    patientId: string;
    doctorName?: string | null;
    practitionerRoleId?: string | null;
    status?: string;
    appStatus?: string | null;
    startAt: string;
    reasonText?: string | null;
    queueNumber?: number | null;
    isWalkIn?: boolean;
    createdAt: string;
    resource?: any;
};

export const isUuidLike = (value?: string | null): boolean => {
    if (!value) return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
};

export const normalizeDoctorDisplayName = (...candidates: Array<string | null | undefined>): string => {
    for (const candidate of candidates) {
        const normalized = (candidate || '').trim();
        if (!normalized || isUuidLike(normalized)) {
            continue;
        }
        return normalized;
    }
    return '';
};

export const normalizeAppointmentStatus = (appStatus?: string | null, status?: string): AppointmentStatus => {
    const normalizedApp = (appStatus || '').toUpperCase();
    if (normalizedApp === 'PENDING') return AppointmentStatus.PENDING;
    if (normalizedApp === 'CONFIRMED') return AppointmentStatus.CONFIRMED;
    if (normalizedApp === 'ARRIVED') return AppointmentStatus.ARRIVED;
    if (normalizedApp === 'CANCELLED') return AppointmentStatus.CANCELLED;
    if (normalizedApp === 'COMPLETED') return AppointmentStatus.COMPLETED;

    const normalizedFhir = (status || '').toLowerCase();
    if (normalizedFhir === 'proposed') return AppointmentStatus.PENDING;
    if (normalizedFhir === 'booked') return AppointmentStatus.CONFIRMED;
    if (normalizedFhir === 'arrived') return AppointmentStatus.ARRIVED;
    if (normalizedFhir === 'cancelled' || normalizedFhir === 'noshow') return AppointmentStatus.CANCELLED;
    if (normalizedFhir === 'fulfilled') return AppointmentStatus.COMPLETED;

    return AppointmentStatus.PENDING;
};

export const toUiAppointment = (row: AppointmentApiRecord): Appointment => {
    const start = new Date(row.startAt);
    const resource = row.resource || {};
    const appData = resource.appData || {};
    const practitionerRoleId = isUuidLike(appData.practitionerRoleId)
        ? appData.practitionerRoleId
        : (isUuidLike(row.practitionerRoleId) ? row.practitionerRoleId : undefined);

    return {
        id: row.id,
        patientId: row.patientId,
        patientName: appData.patientName || '',
        doctorName: normalizeDoctorDisplayName(appData.doctorName, row.doctorName, appData.practitionerRoleId, row.practitionerRoleId),
        practitionerRoleId,
        date: appData.date || (Number.isNaN(start.getTime()) ? '' : start.toISOString().split('T')[0]),
        time: appData.time || (Number.isNaN(start.getTime()) ? '' : start.toISOString().slice(11, 16)),
        reason: appData.reason || row.reasonText || '',
        status: normalizeAppointmentStatus(row.appStatus, row.status),
        notes: appData.notes,
        queueNumber: row.queueNumber ?? undefined,
        isWalkIn: !!row.isWalkIn,
        isUrgent: !!appData.isUrgent,
        isLate: !!appData.isLate,
        queueCategory: appData.queueCategory,
        queuePosition: typeof appData.queuePosition === 'number' ? appData.queuePosition : undefined,
        nowServingNumber: typeof appData.nowServingNumber === 'number' ? appData.nowServingNumber : undefined,
        peopleAhead: typeof appData.peopleAhead === 'number' ? appData.peopleAhead : undefined,
        estimatedWaitMinutes: typeof appData.estimatedWaitMinutes === 'number' ? appData.estimatedWaitMinutes : undefined,
        queueLifecycleStatus: typeof appData.queueLifecycleStatus === 'string' ? appData.queueLifecycleStatus : undefined,
        departureLog: typeof appData.departureLog === 'string' ? appData.departureLog : undefined,
        createdAt: row.createdAt,
    };
};

const statusToAppStatus = (status: AppointmentStatus): string => {
    if (status === AppointmentStatus.PENDING) return 'PENDING';
    if (status === AppointmentStatus.CONFIRMED) return 'CONFIRMED';
    if (status === AppointmentStatus.ARRIVED) return 'ARRIVED';
    if (status === AppointmentStatus.CANCELLED) return 'CANCELLED';
    return 'COMPLETED';
};

export const useAppointments = (isAuthenticated: boolean, refreshToken: number = 0) => {
    const [appointments, setAppointments] = useState<Appointment[]>([]);

    useEffect(() => {
        if (!isAuthenticated) {
            setAppointments([]);
            return;
        }

        let isMounted = true;
        let authFailed = false;

        const fetchAppointments = async () => {
            if (authFailed) {
                return;
            }

            try {
                const response = await fetch('/api/fhir/Appointment', {
                    credentials: 'include'
                });
                if (response.status === 401) {
                    authFailed = true;
                    if (isMounted) {
                        setAppointments([]);
                    }
                    dispatchSessionExpired({ message: 'Your session expired while loading appointments. Please sign in again.' });
                    return;
                }
                if (!response.ok) {
                    throw new Error(`Failed to fetch appointments (${response.status}).`);
                }
                const rows = (await response.json()) as AppointmentApiRecord[];
                if (isMounted) {
                    setAppointments(Array.isArray(rows) ? rows.map(toUiAppointment) : []);
                }
            } catch (error) {
                console.error('Appointment fetch failed:', error);
            }
        };

        fetchAppointments();

        const interval = setInterval(fetchAppointments, 15000);

        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, [isAuthenticated, refreshToken]);

    const requestAppointment = async (apt: Omit<Appointment, 'id' | 'status' | 'createdAt'>) => {
        const practitionerRoleId = isUuidLike(apt.practitionerRoleId) ? apt.practitionerRoleId : undefined;
        const response = await fetch('/api/fhir/Appointment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                patientId: apt.patientId,
                practitionerRoleId,
                doctorName: apt.doctorName,
                date: apt.date,
                time: apt.time,
                reason: apt.reason,
                appStatus: 'PENDING',
                isWalkIn: false,
                resource: {
                    appData: {
                        patientName: apt.patientName,
                        doctorName: apt.doctorName,
                        practitionerRoleId,
                        date: apt.date,
                        time: apt.time,
                        reason: apt.reason,
                        notes: apt.notes || ''
                    }
                }
            })
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while creating an appointment. Please sign in again.' });
            }
            let message = `Failed to create appointment (${response.status}).`;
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

        const created = (await response.json()) as AppointmentApiRecord;
        const uiAppointment = toUiAppointment(created);
        setAppointments(prev => [uiAppointment, ...prev]);
    };

    const updateAppointmentStatus = async (aptId: string, status: AppointmentStatus, queueNumber?: number) => {
        const response = await fetch(`/api/fhir/Appointment/${aptId}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                appStatus: statusToAppStatus(status),
                queueNumber
            })
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while updating an appointment. Please sign in again.' });
            }
            let message = `Failed to update appointment (${response.status}).`;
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

        const updated = (await response.json()) as AppointmentApiRecord;
        const uiAppointment = toUiAppointment(updated);
        setAppointments(prev => prev.map(apt => (apt.id === aptId ? uiAppointment : apt)));
    };

    const addWalkIn = async (apt: Omit<Appointment, 'id' | 'status' | 'createdAt' | 'queueNumber' | 'isWalkIn'>) => {
        const practitionerRoleId = isUuidLike(apt.practitionerRoleId) ? apt.practitionerRoleId : undefined;
        const response = await fetch('/api/fhir/Appointment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                patientId: apt.patientId,
                practitionerRoleId,
                doctorName: apt.doctorName,
                date: apt.date,
                time: apt.time,
                reason: apt.reason,
                appStatus: 'CONFIRMED',
                isWalkIn: true,
                resource: {
                    appData: {
                        patientName: apt.patientName,
                        doctorName: apt.doctorName,
                        practitionerRoleId,
                        date: apt.date,
                        time: apt.time,
                        reason: apt.reason,
                        notes: apt.notes || ''
                    }
                }
            })
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while creating a walk-in appointment. Please sign in again.' });
            }
            let message = `Failed to create walk-in appointment (${response.status}).`;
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

        const created = (await response.json()) as AppointmentApiRecord;
        const uiAppointment = toUiAppointment(created);
        setAppointments(prev => [uiAppointment, ...prev]);
    };

    const updateAppointmentQueueEvent = async (aptId: string, event: string, details?: Record<string, unknown>) => {
        const response = await fetch(`/api/fhir/Appointment/${aptId}/queue-event`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({ event, ...(details || {}) })
        });

        if (!response.ok) {
            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while updating the queue. Please sign in again.' });
            }
            let message = `Failed to apply queue event (${response.status}).`;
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

        const updated = (await response.json()) as AppointmentApiRecord;
        const uiAppointment = toUiAppointment(updated);
        setAppointments(prev => prev.map(apt => (apt.id === aptId ? uiAppointment : apt)));
    };

    return {
        appointments,
        setAppointments,
        requestAppointment,
        updateAppointmentStatus,
        addWalkIn,
        updateAppointmentQueueEvent
    };
};

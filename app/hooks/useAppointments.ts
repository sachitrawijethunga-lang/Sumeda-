import { useState, useEffect } from 'react';
import { Appointment, AppointmentStatus } from '../types';

type AppointmentApiRecord = {
    id: string;
    patientId: string;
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

const normalizeAppointmentStatus = (appStatus?: string | null, status?: string): AppointmentStatus => {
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

const toUiAppointment = (row: AppointmentApiRecord): Appointment => {
    const start = new Date(row.startAt);
    const resource = row.resource || {};
    const appData = resource.appData || {};

    return {
        id: row.id,
        patientId: row.patientId,
        patientName: appData.patientName || '',
        doctorName: appData.doctorName || row.practitionerRoleId || '',
        practitionerRoleId: appData.practitionerRoleId || row.practitionerRoleId || undefined,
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

        const fetchAppointments = async () => {
            try {
                const response = await fetch('/api/fhir/Appointment', {
                    credentials: 'include'
                });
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
        const response = await fetch('/api/fhir/Appointment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                patientId: apt.patientId,
                practitionerRoleId: apt.practitionerRoleId || apt.doctorName,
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
                        practitionerRoleId: apt.practitionerRoleId || apt.doctorName,
                        date: apt.date,
                        time: apt.time,
                        reason: apt.reason,
                        notes: apt.notes || ''
                    }
                }
            })
        });

        if (!response.ok) {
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
        const response = await fetch('/api/fhir/Appointment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                patientId: apt.patientId,
                practitionerRoleId: apt.practitionerRoleId || apt.doctorName,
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
                        practitionerRoleId: apt.practitionerRoleId || apt.doctorName,
                        date: apt.date,
                        time: apt.time,
                        reason: apt.reason,
                        notes: apt.notes || ''
                    }
                }
            })
        });

        if (!response.ok) {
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

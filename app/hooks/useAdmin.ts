import { useState, useEffect, useRef } from 'react';
import { AdminConfig as AdminConfigType, DoctorSchedule } from '../types';
import { DEFAULT_ADMIN_CONFIG } from '../constants';
import { dispatchSessionExpired } from '../utils/authEvents';

import { User } from '../types';

// Authentication is now handled via HTTP-only cookies
// getAuthHeaders is no longer needed - use credentials: 'include' in fetch calls

export const useAdmin = (
    isAuthenticated: boolean,
    doctors: User[] = [],
    isAdmin: boolean = false,
    canReadConfig: boolean = true
) => {
    const [adminConfig, setAdminConfigState] = useState<AdminConfigType>(DEFAULT_ADMIN_CONFIG);
    const [doctorSchedules, setDoctorSchedulesState] = useState<DoctorSchedule[]>([]);

    const isAdminRef = useRef(isAdmin);
    useEffect(() => {
        isAdminRef.current = isAdmin;
    }, [isAdmin]);

    useEffect(() => {
        if (!isAuthenticated) {
            setAdminConfigState(DEFAULT_ADMIN_CONFIG);
            setDoctorSchedulesState([]);
            return;
        }

        let isMounted = true;

        const syncDoctorsIntoConfig = (config: AdminConfigType) => {
            if (!isAdminRef.current || doctors.length === 0) {
                return config;
            }

            const doctorNames = doctors.map(d => d.name);
            const updatedConfig: AdminConfigType = {
                ...config,
                doctors: doctorNames,
                doctorCharges: { ...(config.doctorCharges || {}) }
            };

            doctorNames.forEach(name => {
                if (updatedConfig.doctorCharges[name] === undefined) {
                    updatedConfig.doctorCharges[name] = 1000;
                }
            });

            return updatedConfig;
        };

        const loadAdminData = async () => {
            try {
                if (!canReadConfig) {
                    const response = await fetch('/api/portal/config', {
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        credentials: 'include'
                    });

                    if (response.status === 401) {
                        dispatchSessionExpired({ message: 'Your session expired while loading portal settings. Please sign in again.' });
                        if (isMounted) {
                            setAdminConfigState(DEFAULT_ADMIN_CONFIG);
                            setDoctorSchedulesState([]);
                        }
                        return;
                    }

                    if (!response.ok) {
                        throw new Error(`Failed to fetch portal config (${response.status})`);
                    }

                    const portalData = await response.json();

                    if (!isMounted) {
                        return;
                    }

                    const portalConfig: AdminConfigType = {
                        ...DEFAULT_ADMIN_CONFIG,
                        doctors: Array.isArray(portalData?.doctors) ? portalData.doctors : [],
                        portalSettings: {
                            ...DEFAULT_ADMIN_CONFIG.portalSettings,
                            ...(portalData?.portalSettings || {})
                        }
                    };

                    setAdminConfigState(portalConfig);
                    setDoctorSchedulesState(Array.isArray(portalData?.doctorSchedules) ? portalData.doctorSchedules : []);
                    return;
                }

                const [configRes, scheduleRes] = await Promise.all([
                    fetch('/api/admin/config', {
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        credentials: 'include'
                    }),
                    fetch('/api/admin/doctor-schedules', {
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        credentials: 'include'
                    })
                ]);

                if (configRes.status === 401 || scheduleRes.status === 401) {
                    dispatchSessionExpired({ message: 'Your session expired while loading admin settings. Please sign in again.' });
                    if (isMounted) {
                        setAdminConfigState(syncDoctorsIntoConfig(DEFAULT_ADMIN_CONFIG));
                        setDoctorSchedulesState([]);
                    }
                    return;
                }

                if (!configRes.ok) {
                    throw new Error(`Failed to fetch admin config (${configRes.status})`);
                }

                if (!scheduleRes.ok) {
                    throw new Error(`Failed to fetch doctor schedules (${scheduleRes.status})`);
                }

                const configData = (await configRes.json()) as AdminConfigType;
                const schedulesData = (await scheduleRes.json()) as DoctorSchedule[];

                if (!isMounted) {
                    return;
                }

                const syncedConfig = syncDoctorsIntoConfig(configData || DEFAULT_ADMIN_CONFIG);
                setAdminConfigState(syncedConfig);
                setDoctorSchedulesState(Array.isArray(schedulesData) ? schedulesData : []);
            } catch (error) {
                console.error('Failed to load admin data:', error);
                if (isMounted) {
                    setAdminConfigState(syncDoctorsIntoConfig(DEFAULT_ADMIN_CONFIG));
                    setDoctorSchedulesState([]);
                }
            }
        };

        loadAdminData();

        return () => {
            isMounted = false;
        };
    }, [isAuthenticated, doctors, isAdmin, canReadConfig]);

    const setAdminConfig = async (newConfig: AdminConfigType) => {
        if (!isAdminRef.current) return;
        setAdminConfigState(prev => ({ ...prev, ...newConfig }));
        try {
            const response = await fetch('/api/admin/config', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({ ...adminConfig, ...newConfig })
            });

            if (response.status === 401) {
                dispatchSessionExpired({ message: 'Your session expired while saving system configuration. Please sign in again.' });
            }

            if (!response.ok) {
                throw new Error(`Failed to save admin config (${response.status})`);
            }
        } catch (error) {
            console.error('Failed to save admin config:', error);
        }
    };

    const setDoctorSchedules = async (schedules: DoctorSchedule[]) => {
        const response = await fetch('/api/admin/doctor-schedules', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(schedules)
        });

        if (response.status === 401) {
            dispatchSessionExpired({ message: 'Your session expired while saving doctor schedules. Please sign in again.' });
        }

        if (!response.ok) {
            let message = `Failed to save schedules (${response.status})`;
            try {
                const payload = await response.json();
                if (payload?.error) {
                    message = payload.error;
                }
            } catch {
                // Ignore non-JSON error body.
            }
            throw new Error(message);
        }

        setDoctorSchedulesState(schedules);
    };

    return {
        adminConfig,
        setAdminConfig,
        doctorSchedules,
        setDoctorSchedules
    };
};

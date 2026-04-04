import { useState, useEffect } from 'react';
import { User, Role } from '../types';

// Authentication is now handled via HTTP-only cookies
// getAuthHeaders is no longer needed - use credentials: 'include' in fetch calls

export const useDoctors = (isAuthenticated: boolean, includeDisabled: boolean = false) => {
    const [doctors, setDoctors] = useState<User[]>([]);

    useEffect(() => {
        if (!isAuthenticated) {
            setDoctors([]);
            return;
        }

        let isMounted = true;

        const fetchDoctors = async () => {
            try {
                const query = includeDisabled ? '?includeDisabled=true' : '';
                const response = await fetch(`/api/admin/doctors${query}`, {
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    credentials: 'include'
                });

                if (!response.ok) {
                    throw new Error(`Failed to fetch doctors (${response.status})`);
                }

                const data = await response.json();
                if (isMounted) {
                    setDoctors(
                        Array.isArray(data)
                            ? data.filter((u: User) => String(u.role || '').toUpperCase() === Role.DOCTOR)
                            : []
                    );
                }
            } catch (error) {
                console.error('Failed to fetch doctors:', error);
                if (isMounted) {
                    setDoctors([]);
                }
            }
        };

        fetchDoctors();

        return () => {
            isMounted = false;
        };
    }, [isAuthenticated, includeDisabled]);

    return { doctors };
};

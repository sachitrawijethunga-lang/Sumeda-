import { useEffect, useMemo, useState } from 'react';
import { silentFetch } from '../utils/silentFetch';

type ConceptSearchItem = {
    display?: string;
    genericName?: string;
    name?: string;
    conceptClass?: string;
};

type ConceptSearchResponse = {
    data?: ConceptSearchItem[];
};

type UseOpenmrsConceptSearchOptions = {
    searchEndpoint?: string;
    baseOptions?: string[];
    minSearchLength?: number;
    limit?: number;
    debounceMs?: number;
    failureLabel: string;
};

const normalizeLabel = (value: string) => value.trim().replace(/\s+/g, ' ');

const dedupeLabels = (values: string[]) => {
    const seen = new Map<string, string>();

    values.forEach((value) => {
        const normalized = normalizeLabel(value);
        if (!normalized) {
            return;
        }

        const key = normalized.toLowerCase();
        if (!seen.has(key)) {
            seen.set(key, normalized);
        }
    });

    return Array.from(seen.values()).sort((left, right) => left.localeCompare(right));
};

const extractConceptLabel = (item: ConceptSearchItem) => normalizeLabel(String(item.display || item.genericName || item.name || ''));

const getAllowedConceptClasses = (searchEndpoint?: string) => {
    const endpoint = (searchEndpoint || '').toLowerCase();

    if (endpoint.includes('/tests/')) {
        return ['test', 'procedure'];
    }

    if (endpoint.includes('/diagnoses/')) {
        return ['diagnosis'];
    }

    if (endpoint.includes('/allergies/')) {
        return ['finding', 'drug', 'symptom/finding', 'symptom', 'allergy'];
    }

    if (endpoint.includes('/drugs/')) {
        return ['drug'];
    }

    return [] as string[];
};

export const useOpenmrsConceptSearch = ({
    searchEndpoint,
    baseOptions = [],
    minSearchLength = 2,
    limit = 30,
    debounceMs = 300,
    failureLabel,
}: UseOpenmrsConceptSearchOptions) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [remoteOptions, setRemoteOptions] = useState<string[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);

    const normalizedBaseOptions = useMemo(() => dedupeLabels(baseOptions), [baseOptions]);

    useEffect(() => {
        const trimmed = searchTerm.trim();

        if (!searchEndpoint || trimmed.length < minSearchLength) {
            setRemoteOptions([]);
            setIsSearching(false);
            setSearchError(null);
            return;
        }

        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            setIsSearching(true);
            setSearchError(null);

            try {
                const query = new URLSearchParams({
                    q: trimmed,
                    limit: String(limit),
                });

                const response = await silentFetch(`${searchEndpoint}?${query.toString()}`, {
                    credentials: 'include',
                    signal: controller.signal,
                });

                if (!response.ok) {
                    throw new Error(`${failureLabel} (${response.status}).`);
                }

                const payload = await response.json() as ConceptSearchResponse;
                const allowedConceptClasses = getAllowedConceptClasses(searchEndpoint);
                const fetched = Array.isArray(payload.data)
                    ? payload.data
                        .filter((item) => {
                            if (!allowedConceptClasses.length) {
                                return true;
                            }

                            if (!item.conceptClass) {
                                return false;
                            }

                            return allowedConceptClasses.includes(normalizeLabel(item.conceptClass).toLowerCase());
                        })
                        .map(extractConceptLabel)
                        .filter((label) => label.length > 0)
                    : [];

                if (!controller.signal.aborted) {
                    setRemoteOptions(dedupeLabels(fetched));
                }
            } catch (error) {
                if (controller.signal.aborted) {
                    return;
                }

                setRemoteOptions([]);
                setSearchError(error instanceof Error ? error.message : `${failureLabel}.`);
            } finally {
                if (!controller.signal.aborted) {
                    setIsSearching(false);
                }
            }
        }, debounceMs);

        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [searchEndpoint, searchTerm, minSearchLength, limit, debounceMs, failureLabel]);

    const options = useMemo(
        () => dedupeLabels([...normalizedBaseOptions, ...remoteOptions]),
        [normalizedBaseOptions, remoteOptions]
    );

    return {
        searchTerm,
        setSearchTerm,
        options,
        isSearching,
        searchError,
    };
};
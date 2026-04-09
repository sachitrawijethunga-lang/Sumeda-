import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { silentFetch } from '../utils/silentFetch';

const UUID_SUFFIX_PATTERN = /\s*\((?=[^)]*[0-9a-f])(?=[^)]*(?:-|\.{3}|[0-9a-f]{6,}))[^)]*\)\s*$/i;
const toDisplayLabel = (value: string) => value.replace(UUID_SUFFIX_PATTERN, '').trim();

interface CatalogManagerProps {
    title: string;
    items: string[];
    onAdd: (item: string) => void;
    onRemove: (item: string) => void;
    placeholder?: string;
    searchEndpoint?: string;
}

const getAllowedConceptClasses = (searchEndpoint?: string) => {
    const endpoint = (searchEndpoint || '').toLowerCase();

    if (endpoint.includes('/tests/')) {
        return ['test', 'procedure', 'labset', 'convset', 'misc order'];
    }

    if (endpoint.includes('/diagnoses/')) {
        return ['diagnosis'];
    }

    if (endpoint.includes('/allergies/')) {
        return ['allergy', 'finding', 'symptom/finding', 'diagnosis', 'drug'];
    }

    if (endpoint.includes('/drugs/')) {
        return ['drug'];
    }

    return [] as string[];
};

export const AutocompleteCatalogManager: React.FC<CatalogManagerProps> = ({ 
    title,
    items, 
    onAdd, 
    onRemove, 
    placeholder = "Add new item...",
    searchEndpoint
}) => {
    const [inputValue, setInputValue] = useState('');
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [showDropdown, setShowDropdown] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    const normalizedExisting = useMemo(
        () => new Set(items.map((item) => toDisplayLabel(item).toLowerCase())),
        [items]
    );

    useEffect(() => {
        if (!searchEndpoint || inputValue.trim().length < 2) {
            setSuggestions([]);
            setSearchError(null);
            return;
        }

        const controller = new AbortController();
        const timer = setTimeout(async () => {
            setIsLoading(true);
            setSearchError(null);
            try {
                const res = await silentFetch(`${searchEndpoint}?q=${encodeURIComponent(inputValue.trim())}&limit=10`, {
                    credentials: 'include',
                    signal: controller.signal,
                });

                if (!res.ok) {
                    throw new Error(`Search failed (${res.status})`);
                }

                if (res.ok) {
                    const payload = await res.json();
                    const allowedConceptClasses = getAllowedConceptClasses(searchEndpoint);
                    if (Array.isArray(payload.data)) {
                        const nextSuggestions = payload.data
                            .filter((item: any) => {
                                if (!allowedConceptClasses.length) {
                                    return true;
                                }

                                if (!item?.conceptClass) {
                                    return false;
                                }

                                return allowedConceptClasses.includes(String(item.conceptClass).trim().toLowerCase());
                            })
                            .map((d: any) => toDisplayLabel(String(d.display || d.genericName || d.name || '').trim()))
                            .filter((value: string) => value.length > 0)
                            .filter((value: string) => !normalizedExisting.has(value.toLowerCase()));
                        setSuggestions(Array.from(new Set<string>(nextSuggestions)).slice(0, 10));
                    } else {
                        setSuggestions([]);
                    }
                }
            } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }
                setSuggestions([]);
                setSearchError(err instanceof Error ? err.message : 'Search failed');
            } finally {
                setIsLoading(false);
            }
        }, 300);

        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [inputValue, searchEndpoint, normalizedExisting]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setShowDropdown(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleAdd = (val: string) => {
        const v = toDisplayLabel(val.trim());
        if (v && !normalizedExisting.has(v.toLowerCase())) {
            onAdd(v);
            setInputValue('');
            setShowDropdown(false);
            setSuggestions([]);
            setSearchError(null);
        }
    };

    return (
        <div className="md:col-span-2 space-y-4" ref={containerRef} data-catalog-manager={title}>
            <div className="relative flex gap-2">
                <div className="relative flex-1">
                    <input 
                        type="text" 
                        className="w-full border-2 border-slate-100 rounded-2xl p-4 outline-none focus:ring-4 focus:ring-teal-50 font-bold"
                        placeholder={placeholder}
                        value={inputValue}
                        onChange={(e) => {
                            e.stopPropagation();
                            setInputValue(e.target.value);
                            setShowDropdown(true);
                        }}
                        onFocus={() => setShowDropdown(true)}
                        onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAdd(inputValue);
                            }
                        }}
                    />
                    {isLoading && (
                        <div className="absolute right-4 top-1/2 -translate-y-1/2">
                            <Loader2 className="animate-spin text-slate-400" size={18} />
                        </div>
                    )}
                    {showDropdown && inputValue.trim().length >= 2 && (
                        <ul className="absolute z-10 w-full mt-2 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto">
                            {searchError && (
                                <li className="px-4 py-3 text-rose-600 text-sm font-semibold">{searchError}</li>
                            )}
                            {!searchError && !isLoading && suggestions.length === 0 && (
                                <li className="px-4 py-3 text-slate-500 text-sm font-semibold">No matching results found</li>
                            )}
                            {!searchError && suggestions.map((s) => (
                                <li
                                    key={`${title}-suggestion-${s}`}
                                    className="px-4 py-3 hover:bg-slate-50 cursor-pointer font-semibold text-slate-700 border-b border-slate-50 last:border-0"
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        handleAdd(s);
                                    }}
                                >
                                    {s}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                <button 
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleAdd(inputValue)}
                    className="bg-teal-600 text-white px-6 rounded-2xl font-black shadow-lg hover:bg-teal-700 transition-all"
                >
                    Add
                </button>
            </div>

            <div className="flex flex-wrap gap-2">
                {items.map((item) => (
                    <div key={`${title}-item-${item}`} className="bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-xl flex items-center gap-2 font-bold text-sm shadow-sm group">
                        {toDisplayLabel(item)}
                        <button 
                            type="button"
                            onClick={() => onRemove(item)} 
                            className="bg-rose-100 text-rose-600 rounded-full p-1 opacity-0 group-hover:opacity-100 transition-all hover:bg-rose-500 hover:text-white"
                        >
                            <X size={12} />
                        </button>
                    </div>
                ))}
                {items.length === 0 && (
                    <div className="text-sm font-semibold text-slate-400 italic">No items configured.</div>
                )}
            </div>
        </div>
    );
};
import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { SearchableSelect } from './SearchableSelect';
import { useOpenmrsConceptSearch } from '../hooks/useOpenmrsConceptSearch';

interface CatalogManagerProps {
    title: string;
    items: string[];
    onAdd: (item: string) => void;
    onRemove: (item: string) => void;
    placeholder?: string;
    searchEndpoint?: string;
}

const normalizeLabel = (value: string) => value.trim().replace(/\s+/g, ' ');

export const CatalogManager: React.FC<CatalogManagerProps> = ({
    title,
    items,
    onAdd,
    onRemove,
    placeholder = 'Add new item...',
    searchEndpoint,
}) => {
    const [inputValue, setInputValue] = useState('');

    const {
        options,
        isSearching,
        searchError,
        setSearchTerm,
    } = useOpenmrsConceptSearch({
        searchEndpoint,
        baseOptions: items,
        failureLabel: `Failed to fetch ${title.toLowerCase()} concepts`,
    });

    const dedupedItems = useMemo(() => {
        const seen = new Set<string>();
        const values: string[] = [];

        for (const item of items || []) {
            const normalized = normalizeLabel(item || '');
            if (!normalized) {
                continue;
            }

            const key = normalized.toLowerCase();
            if (seen.has(key)) {
                continue;
            }

            seen.add(key);
            values.push(normalized);
        }

        return values;
    }, [items]);

    const handleAdd = () => {
        const val = normalizeLabel(inputValue);
        if (!val) {
            return;
        }

        const exists = dedupedItems.some((item) => item.toLowerCase() === val.toLowerCase());
        if (!exists) {
            onAdd(val);
        }
        setInputValue('');
    };

    return (
        <div className="md:col-span-2 space-y-4">
            <div className="flex gap-2 items-start">
                <div className="flex-1">
                    {searchEndpoint ? (
                        <SearchableSelect
                            options={options}
                            value={inputValue}
                            onChange={(val) => setInputValue(val)}
                            onSearchTermChange={setSearchTerm}
                            isLoading={isSearching}
                            placeholder={placeholder}
                            allowCustom={true}
                            onCustomAdd={(val) => setInputValue(val)}
                            emptyMessage={searchError || 'No results found'}
                        />
                    ) : (
                        <input
                            type="text"
                            className="w-full border-2 border-slate-100 rounded-2xl p-4 outline-none focus:ring-4 focus:ring-teal-50 font-bold"
                            placeholder={placeholder}
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAdd();
                                }
                            }}
                        />
                    )}
                </div>
                <button
                    type="button"
                    onClick={(e) => {
                        e.preventDefault();
                        handleAdd();
                    }}
                    className="bg-teal-600 text-white px-6 py-4 rounded-2xl font-black shadow-lg hover:bg-teal-700 transition-all flex items-center justify-center mt-[2px]"
                >
                    Add
                </button>
            </div>

            <div className="flex flex-wrap gap-2 mt-4">
                {dedupedItems.map((item) => (
                    <span key={item} className="bg-white border border-slate-200 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 shadow-sm">
                        {item}
                        <button
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                onRemove(item);
                            }}
                            className="text-slate-300 hover:text-red-500"
                        >
                            <X size={14} />
                        </button>
                    </span>
                ))}
            </div>
        </div>
    );
};

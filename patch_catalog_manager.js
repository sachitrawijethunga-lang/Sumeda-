const fs = require('fs');

const code = `
import React, { useState, useCallback } from 'react';
import { X, Plus, Activity } from 'lucide-react';
import { SearchableSelect } from './SearchableSelect';

interface CatalogManagerProps {
    title: string;
    items: string[];
    onAdd: (item: string) => void;
    onRemove: (item: string) => void;
    placeholder?: string;
    searchEndpoint?: string;
}

export const CatalogManager: React.FC<CatalogManagerProps> = ({ 
    title, 
    items, 
    onAdd, 
    onRemove, 
    placeholder = "Add new item...",
    searchEndpoint
}) => {
    const [inputValue, setInputValue] = useState('');
    const [asyncOptions, setAsyncOptions] = useState<string[]>([]);
    const [isSearching, setIsSearching] = useState(false);

    const fetchOptions = useCallback(async (term: string) => {
        if (!searchEndpoint || term.length < 2) {
            setAsyncOptions([]);
            return;
        }

        setIsSearching(true);
        try {
            const sep = searchEndpoint.includes('?') ? '&' : '?';
            const res = await fetch(\`\${searchEndpoint}${sep}q=\${encodeURIComponent(term)}&limit=25\`, {
                credentials: 'include'
            });
            if (res.ok) {
                const payload = await res.json();
                const mappedOptions = Array.isArray(payload?.data)
                    ? payload.data
                        .map((item: any) => String(item?.display || item?.genericName || item?.name || '').trim())
                        .filter((val: string) => val.length > 0)
                    : [];
                setAsyncOptions(Array.from(new Set(mappedOptions)).slice(0, 50));
            }
        } catch (error) {
            console.error(error);
        } finally {
            setIsSearching(false);
        }
    }, [searchEndpoint]);

    const handleAdd = () => {
        const val = inputValue.trim();
        if (val && !items.includes(val)) {
            onAdd(val);
            setInputValue('');
        }
    };

    return (
        <div className="md:col-span-2 space-y-4">
            <div className="flex gap-2 items-start">
                <div className="flex-1">
                    {searchEndpoint ? (
                        <SearchableSelect
                            options={asyncOptions}
                            value={inputValue}
                            onChange={(val) => setInputValue(val)}
                            onSearchTermChange={fetchOptions}
                            isLoading={isSearching}
                            placeholder={placeholder}
                            allowCustom={true}
                            onCustomAdd={(val) => setInputValue(val)}
                        />
                    ) : (
                        <input 
                            type="text" 
                            className="w-full border border-slate-200 rounded-xl p-3 outline-none focus:ring-2 focus:ring-teal-200"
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
                    onClick={handleAdd}
                    className="bg-teal-600 text-white px-6 py-3 rounded-xl font-black shadow-sm hover:bg-teal-700 transition-all flex mt-[2px]"
                >
                    Add
                </button>
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
                {(items || []).map(item => (
                    <span key={item} className="bg-white border border-slate-200 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 shadow-sm">
                        {item}
                        <button 
                            type="button"
                            onClick={() => onRemove(item)}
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
`;
fs.writeFileSync('/root/emr-production/app/components/CatalogManager.tsx', code);

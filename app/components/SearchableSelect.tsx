import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, Search, Plus } from 'lucide-react';

const UUID_SUFFIX_PATTERN = /\s*\((?=[^)]*[0-9a-f])(?=[^)]*(?:-|\.{3}|[0-9a-f]{6,}))[^)]*\)\s*$/i;
const toDisplayLabel = (value: string) => value.replace(UUID_SUFFIX_PATTERN, '').trim();

interface SearchableSelectProps {
    options: string[];
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    allowCustom?: boolean;
    onCustomAdd?: (val: string) => void;
    className?: string;
    onSearchTermChange?: (term: string) => void;
    isLoading?: boolean;
    emptyMessage?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({ 
    options, 
    value, 
    onChange, 
    placeholder = "Select...", 
    allowCustom = false,
    onCustomAdd,
    className = "",
    onSearchTermChange,
    isLoading = false,
    emptyMessage = 'No results found'
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
    const containerRef = useRef<HTMLDivElement>(null);

    const filteredOptions = (options || []).filter(opt => 
        opt.toLowerCase().includes(searchTerm.toLowerCase())
    );

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        if (onSearchTermChange) {
            onSearchTermChange(searchTerm);
        }
    }, [searchTerm, onSearchTermChange]);

    useEffect(() => {
        setHighlightedIndex(filteredOptions.length > 0 ? 0 : -1);
    }, [searchTerm, filteredOptions.length]);

    const handleSelect = (val: string) => {
        onChange(val);
        setSearchTerm('');
        setHighlightedIndex(-1);
        setIsOpen(false);
    };

    return (
        <div className={`relative ${className}`} ref={containerRef}>
            <div 
                onClick={() => setIsOpen(!isOpen)}
                className="w-full border rounded-md p-2 bg-white flex justify-between items-center cursor-pointer min-h-[40px] text-sm"
            >
                <span className={value ? "text-gray-900" : "text-gray-400"}>
                    {value ? toDisplayLabel(value) : placeholder}
                </span>
                <ChevronDown size={16} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </div>

            {isOpen && (
                <div className="absolute z-50 w-full mt-1 bg-white border rounded-md shadow-lg max-h-60 overflow-hidden flex flex-col">
                    <div className="p-2 border-b bg-gray-50 flex items-center gap-2">
                        <Search size={14} className="text-gray-400" />
                        <input 
                            autoFocus
                            type="text" 
                            className="w-full bg-transparent outline-none text-sm" 
                            placeholder="Type to search..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    setHighlightedIndex((prev) => {
                                        const next = prev + 1;
                                        return next >= filteredOptions.length ? 0 : next;
                                    });
                                    return;
                                }

                                if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    setHighlightedIndex((prev) => {
                                        const next = prev - 1;
                                        return next < 0 ? filteredOptions.length - 1 : next;
                                    });
                                    return;
                                }

                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
                                        handleSelect(filteredOptions[highlightedIndex]);
                                        return;
                                    }

                                    if (allowCustom && searchTerm && !(options || []).includes(searchTerm)) {
                                        if (onCustomAdd) onCustomAdd(searchTerm);
                                        handleSelect(searchTerm);
                                    }
                                }
                            }}
                        />
                    </div>
                    <div className="overflow-y-auto flex-1">
                        {isLoading ? (
                            <div className="p-4 text-center text-sm text-gray-400 italic">
                                Searching...
                            </div>
                        ) : filteredOptions.length > 0 ? (
                            filteredOptions.map((opt, idx) => (
                                <div 
                                    key={`${opt}-${idx}`}
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        handleSelect(opt);
                                    }}
                                    className={`p-2 text-sm cursor-pointer ${highlightedIndex === idx ? 'bg-teal-50 text-teal-700' : 'hover:bg-teal-50 hover:text-teal-700'}`}
                                >
                                    {toDisplayLabel(opt)}
                                </div>
                            ))
                        ) : (
                            <div className="p-4 text-center text-sm text-gray-400 italic">
                                {emptyMessage}
                            </div>
                        )}
                        
                        {allowCustom && searchTerm && !(options || []).includes(searchTerm) && (
                            <div 
                                onClick={() => {
                                    if(onCustomAdd) onCustomAdd(searchTerm);
                                    handleSelect(searchTerm);
                                }}
                                className="p-2 text-sm bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer flex items-center gap-2 font-medium border-t"
                            >
                                <Plus size={14} /> Add "{searchTerm}" as new
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
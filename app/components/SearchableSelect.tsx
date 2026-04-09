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

    const listboxId = React.useId();
    const triggerId = React.useId();
    const activeOptionId = highlightedIndex >= 0 ? `${listboxId}-option-${highlightedIndex}` : undefined;

    return (
        <div className={`relative ${className}`} ref={containerRef}>
            <button
                id={triggerId}
                type="button"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                aria-controls={listboxId}
                aria-activedescendant={isOpen ? activeOptionId : undefined}
                onClick={() => setIsOpen(!isOpen)}
                onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setIsOpen(true);
                    }
                    if (e.key === 'Escape') {
                        setIsOpen(false);
                    }
                }}
                className="field-input flex min-h-[48px] items-center justify-between px-4 py-3 text-left"
            >
                <span className={value ? 'text-slate-900' : 'text-slate-400'}>
                    {value ? toDisplayLabel(value) : placeholder}
                </span>
                <ChevronDown size={16} className={`transition-transform text-slate-500 ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="absolute z-50 w-full mt-2 app-card max-h-72 overflow-hidden flex flex-col">
                    <div className="p-3 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
                        <Search size={14} className="text-slate-400" />
                        <input
                            autoFocus
                            type="text" 
                            role="combobox"
                            aria-controls={listboxId}
                            aria-expanded={isOpen}
                            aria-autocomplete="list"
                            aria-activedescendant={activeOptionId}
                            className="w-full bg-transparent outline-none text-sm text-slate-800"
                            placeholder="Search options"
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

                                if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setIsOpen(false);
                                }
                            }}
                        />
                    </div>
                    <div id={listboxId} role="listbox" aria-labelledby={triggerId} className="overflow-y-auto flex-1">
                        {isLoading ? (
                            <div className="p-4 text-center text-sm text-slate-500">
                                Searching...
                            </div>
                        ) : filteredOptions.length > 0 ? (
                            filteredOptions.map((opt, idx) => (
                                <button
                                    id={`${listboxId}-option-${idx}`}
                                    type="button"
                                    role="option"
                                    aria-selected={highlightedIndex === idx}
                                    key={`${opt}-${idx}`}
                                    onMouseEnter={() => setHighlightedIndex(idx)}
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        handleSelect(opt);
                                    }}
                                    className={`w-full px-4 py-3 text-left text-sm transition-colors ${highlightedIndex === idx ? 'bg-teal-50 text-teal-800' : 'text-slate-700 hover:bg-teal-50 hover:text-teal-800'}`}
                                >
                                    {toDisplayLabel(opt)}
                                </button>
                            ))
                        ) : (
                            <div className="p-4 text-center text-sm text-slate-500">
                                {emptyMessage}
                            </div>
                        )}
                        
                        {allowCustom && searchTerm && !(options || []).includes(searchTerm) && (
                            <button
                                type="button"
                                onClick={() => {
                                    if(onCustomAdd) onCustomAdd(searchTerm);
                                    handleSelect(searchTerm);
                                }}
                                className="w-full px-4 py-3 text-left text-sm bg-teal-50 text-teal-800 hover:bg-teal-100 flex items-center gap-2 font-medium border-t border-slate-100"
                            >
                                <Plus size={14} /> Add "{searchTerm}" as new
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

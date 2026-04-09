
import React from 'react';
import { Plus, X } from 'lucide-react';
import { InvestigationOrder, AdminConfig } from '../types';
import { SearchableSelect } from './SearchableSelect';
import { useOpenmrsConceptSearch } from '../hooks/useOpenmrsConceptSearch';

interface DiagnosticsSectionProps {
    orders: InvestigationOrder[];
    setOrders: React.Dispatch<React.SetStateAction<InvestigationOrder[]>>;
    newOrderName: string;
    setNewOrderName: (val: string) => void;
    config: AdminConfig;
}

export const DiagnosticsSection: React.FC<DiagnosticsSectionProps> = ({
    orders,
    setOrders,
    newOrderName,
    setNewOrderName,
    config
}) => {
    const {
        searchTerm,
        setSearchTerm,
        options: diagnosticsOptions,
        isSearching,
        searchError,
    } = useOpenmrsConceptSearch({
        searchEndpoint: '/api/openmrs/concepts/tests/search',
        baseOptions: config.investigationCatalog,
        failureLabel: 'Diagnostics search failed',
    });

    return (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex justify-between items-center">
                <label className="field-label mb-0">Request new diagnostics</label>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
                <SearchableSelect 
                    options={diagnosticsOptions} 
                    value={newOrderName} 
                    onChange={(value) => {
                        setNewOrderName(value);
                    }}
                    allowCustom={false}
                    onSearchTermChange={setSearchTerm}
                    isLoading={isSearching}
                    emptyMessage={searchTerm.trim().length < 2 ? 'Type at least 2 characters to search diagnostics' : 'No matching diagnostic tests found'}
                    placeholder="Select diagnostic test..." 
                    className="flex-1" 
                />
                <button 
                    type="button"
                    onClick={() => { 
                        if(newOrderName) setOrders([...orders, { id: Date.now().toString(), testName: newOrderName, priority: 'Routine', reason: '', status: 'Ordered' }]); 
                        setNewOrderName(''); 
                    }} 
                    className="btn-primary min-h-11 px-6"
                >
                    Order Test
                </button>
            </div>
            {searchError && <p className="text-sm font-semibold text-rose-600">{searchError}</p>}
            <div className="mt-6 flex flex-wrap gap-2">
                {(orders || []).map(o => (
                    <div key={o.id} className="flex items-center justify-between gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
                        {o.testName}
                        <button type="button" onClick={() => setOrders(orders.filter(x => x.id !== o.id))} className="text-slate-300 hover:text-red-500" aria-label={`Remove ${o.testName}`}>
                            <X size={12}/>
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
};

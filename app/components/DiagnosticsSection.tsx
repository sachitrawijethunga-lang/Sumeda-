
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
                <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Request New Diagnostics</label>
            </div>
            <div className="flex gap-2">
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
                    className="px-10 bg-teal-600 text-white rounded-2xl font-black shadow-lg hover:bg-teal-700 transition-all active:scale-95 h-[40px]"
                >
                    Order Test
                </button>
            </div>
            {searchError && <p className="text-[10px] font-black uppercase tracking-widest text-rose-500">{searchError}</p>}
            <div className="mt-6 flex flex-wrap gap-1.5">
                {(orders || []).map(o => (
                    <div key={o.id} className="flex items-center justify-between gap-2 bg-white border border-slate-200 px-3 py-1 rounded-full text-[9px] font-black text-slate-600 uppercase tracking-tighter shadow-sm">
                        {o.testName}
                        <button type="button" onClick={() => setOrders(orders.filter(x => x.id !== o.id))} className="text-slate-300 hover:text-red-500">
                            <X size={12}/>
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
};

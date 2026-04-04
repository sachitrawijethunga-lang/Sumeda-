
import React from 'react';
import { Plus, X, Clock } from 'lucide-react';
import { Problem, Visit } from '../types';
import { SearchableSelect } from './SearchableSelect';
import { useOpenmrsConceptSearch } from '../hooks/useOpenmrsConceptSearch';

interface DiagnosisSectionProps {
    problems: Problem[];
    setProblems: React.Dispatch<React.SetStateAction<Problem[]>>;
    tempDiagnosis: string;
    setTempDiagnosis: (val: string) => void;
    localDiagnosisList: string[];
    setLocalDiagnosisList: React.Dispatch<React.SetStateAction<string[]>>;
    lastPrescriptionVisit: Visit | null;
}

export const DiagnosisSection: React.FC<DiagnosisSectionProps> = ({
    problems,
    setProblems,
    tempDiagnosis,
    setTempDiagnosis,
    localDiagnosisList,
    setLocalDiagnosisList,
    lastPrescriptionVisit
}) => {
    const {
        searchTerm,
        setSearchTerm,
        options: diagnosisOptions,
        isSearching,
        searchError,
    } = useOpenmrsConceptSearch({
        searchEndpoint: '/api/openmrs/concepts/diagnoses/search',
        baseOptions: localDiagnosisList,
        failureLabel: 'Diagnosis search failed',
    });

    return (
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
            <div className="flex items-center justify-between mb-4">
                <h3 className="font-black text-slate-400 uppercase text-[10px] tracking-widest underline decoration-slate-200 underline-offset-4">Diagnoses / Impressions</h3>
                {lastPrescriptionVisit && lastPrescriptionVisit.problems && lastPrescriptionVisit.problems.length > 0 && (
                    <button 
                        type="button"
                        onClick={() => {
                            const repeated = lastPrescriptionVisit.problems!.map(p => ({
                                ...p,
                                id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
                                isNew: false
                            }));
                            setProblems(prev => [...prev, ...repeated]);
                        }}
                        className="text-[9px] font-black text-slate-400 uppercase hover:text-slate-600 transition-all flex items-center gap-1"
                    >
                        <Clock size={12} /> Repeat Last
                    </button>
                )}
            </div>
            <div className="flex gap-2 mb-5">
                <SearchableSelect 
                    options={diagnosisOptions} 
                    value={tempDiagnosis} 
                    onChange={(value) => {
                        setTempDiagnosis(value);
                    }}
                    allowCustom={false}
                    onSearchTermChange={setSearchTerm}
                    isLoading={isSearching}
                    emptyMessage={searchTerm.trim().length < 2 ? 'Type at least 2 characters to search diagnoses' : 'No matching diagnoses found'}
                    placeholder="Enter clinical impression..." 
                    className="flex-1" 
                />
                <button 
                    type="button"
                    onClick={() => { 
                        if(tempDiagnosis) setProblems([...problems, { id: Date.now().toString(), diagnosis: tempDiagnosis, isNew: true }]); 
                        setTempDiagnosis(''); 
                    }} 
                    className="bg-slate-800 text-white px-5 h-[40px] rounded-xl hover:bg-black transition-all shadow-md active:scale-95"
                >
                    <Plus size={20}/>
                </button>
            </div>
            {searchError && <p className="text-[10px] font-black uppercase tracking-widest text-rose-500 mb-4">{searchError}</p>}
            <div className="space-y-2">
                <div className="flex justify-between items-center mb-1">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Active Diagnoses</span>
                    {problems.length > 0 && (
                        <button type="button" onClick={() => setProblems([])} className="text-[9px] font-black text-red-400 uppercase hover:text-red-600 transition-all">Clear All</button>
                    )}
                </div>
                {(problems || []).map(p => (
                    <div key={p.id} className="flex justify-between items-center bg-teal-50/40 border border-teal-100 px-5 py-3 rounded-2xl text-[11px] font-black text-teal-950 shadow-sm animate-in slide-in-from-left-2 uppercase tracking-tighter">
                        <span>{p.diagnosis}</span>
                        <button type="button" onClick={() => setProblems(problems.filter(x => x.id !== p.id))} className="text-teal-200 hover:text-red-500 transition-all">
                            <X size={18}/>
                        </button>
                    </div>
                ))}
                {problems.length === 0 && <p className="text-[10px] text-slate-300 italic text-center py-4">No active diagnoses recorded.</p>}
            </div>
        </div>
    );
};

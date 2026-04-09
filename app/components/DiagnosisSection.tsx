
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
                <h3 className="text-base font-black tracking-tight text-slate-700 underline decoration-slate-200 underline-offset-4">Diagnoses / Impressions</h3>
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
                        className="btn-ghost px-2 py-2 text-slate-500 hover:bg-slate-50 hover:text-slate-700"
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
                    className="btn-primary h-[40px] px-5 bg-slate-800 hover:bg-black"
                >
                    <Plus size={20}/>
                </button>
            </div>
            {searchError && <p className="mb-4 text-sm font-medium text-rose-500">{searchError}</p>}
            <div className="space-y-2">
                <div className="flex justify-between items-center mb-1">
                    <span className="app-kicker">Active Diagnoses</span>
                    {problems.length > 0 && (
                        <button type="button" onClick={() => setProblems([])} className="btn-ghost px-2 py-2 text-red-400 hover:bg-red-50 hover:text-red-600">Clear All</button>
                    )}
                </div>
                {(problems || []).map(p => (
                    <div key={p.id} className="flex items-center justify-between rounded-2xl border border-teal-100 bg-teal-50/40 px-5 py-3 text-sm font-semibold text-teal-950 shadow-sm animate-in slide-in-from-left-2">
                        <span>{p.diagnosis}</span>
                        <button type="button" onClick={() => setProblems(problems.filter(x => x.id !== p.id))} className="btn-ghost px-2 py-2 text-teal-200 hover:bg-transparent hover:text-red-500" aria-label={`Remove diagnosis ${p.diagnosis}`}>
                            <X size={18}/>
                        </button>
                    </div>
                ))}
                {problems.length === 0 && <p className="py-4 text-center text-sm italic text-slate-300">No active diagnoses recorded.</p>}
            </div>
        </div>
    );
};

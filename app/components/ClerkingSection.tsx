
import React from 'react';
import { SearchableSelect } from './SearchableSelect';
import { Plus, X } from 'lucide-react';
import { AdminConfig } from '../types';
import { useOpenmrsConceptSearch } from '../hooks/useOpenmrsConceptSearch';

interface ClerkingSectionProps {
    presentingComplaints: string;
    setPresentingComplaints: (val: string) => void;
    socialLifestyleHistory: string;
    setSocialLifestyleHistory: (val: string) => void;
    allergies: string[];
    setAllergies: (val: string[]) => void;
    chronicConditions: string[];
    setChronicConditions: (val: string[]) => void;
    familyHistory: string[];
    setFamilyHistory: (val: string[]) => void;
    config: AdminConfig;
    localAllergyList: string[];
    setLocalAllergyList: React.Dispatch<React.SetStateAction<string[]>>;
    localFHList: string[];
    setLocalFHList: React.Dispatch<React.SetStateAction<string[]>>;
    localConditionsList: string[];
    setLocalConditionsList: React.Dispatch<React.SetStateAction<string[]>>;
    tempAllergy: string;
    setTempAllergy: (val: string) => void;
    tempFH: string;
    setTempFH: (val: string) => void;
    tempCondition: string;
    setTempCondition: (val: string) => void;
}

export const ClerkingSection: React.FC<ClerkingSectionProps> = ({
    presentingComplaints,
    setPresentingComplaints,
    socialLifestyleHistory,
    setSocialLifestyleHistory,
    allergies,
    setAllergies,
    chronicConditions,
    setChronicConditions,
    familyHistory,
    setFamilyHistory,
    config,
    localAllergyList,
    setLocalAllergyList,
    localFHList,
    setLocalFHList,
    localConditionsList,
    setLocalConditionsList,
    tempAllergy,
    setTempAllergy,
    tempFH,
    setTempFH,
    tempCondition,
    setTempCondition,
}) => {
    const allergySearch = useOpenmrsConceptSearch({
        searchEndpoint: '/api/openmrs/concepts/allergies/search',
        baseOptions: localAllergyList,
        failureLabel: 'Allergy search failed',
    });

    const chronicSearch = useOpenmrsConceptSearch({
        searchEndpoint: '/api/openmrs/concepts/diagnoses/search',
        baseOptions: localConditionsList,
        failureLabel: 'Chronic condition search failed',
    });

    const familySearch = useOpenmrsConceptSearch({
        searchEndpoint: '/api/openmrs/concepts/diagnoses/search',
        baseOptions: localFHList,
        failureLabel: 'Family history search failed',
    });

    const persistAllergyCatalogItem = async (value: string) => {
        const item = value.trim();
        if (!item) {
            return;
        }

        try {
            await fetch('/api/admin/config/allergy-catalog', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({ item }),
            });
        } catch (error) {
            console.error('Failed to persist allergy catalog item:', error);
        }
    };

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
            <div className="space-y-6">
                {config.visibleClerkingFields.presentingComplaints && (
                    <div>
                        <div className="flex justify-between items-center mb-2">
                            <label className="field-label block">Presenting Complaints</label>
                        </div>
                        <textarea 
                            className="field-input h-32 w-full p-4 text-sm" 
                            placeholder="Patient narrative..." 
                            value={presentingComplaints} 
                            onChange={e => setPresentingComplaints(e.target.value)} 
                        />
                    </div>
                )}
                <div className="p-5 bg-teal-50/20 rounded-2xl border border-teal-100">
                    <div className="flex justify-between items-center mb-4">
                        <label className="block text-sm font-black tracking-tight text-teal-800 underline decoration-teal-200 decoration-2 underline-offset-4">Patient Background Catalog</label>
                        <button 
                            type="button"
                            onClick={() => setAllergies(['No known allergies'])}
                            className="btn-ghost px-2 py-2 text-teal-600 hover:bg-teal-50"
                        >
                            No Allergies
                        </button>
                    </div>
                    <div className="space-y-6">
                        <div className="space-y-2">
                            <label className="field-label">Known Allergies</label>
                            <div className="flex gap-2">
                                <SearchableSelect
                                    options={allergySearch.options}
                                    value={tempAllergy}
                                    onChange={setTempAllergy}
                                    allowCustom={true}
                                    onCustomAdd={(v) => {
                                        setLocalAllergyList(prev => [...prev, v]);
                                        void persistAllergyCatalogItem(v);
                                    }}
                                    onSearchTermChange={allergySearch.setSearchTerm}
                                    isLoading={allergySearch.isSearching}
                                    emptyMessage={allergySearch.searchTerm.trim().length < 2 ? 'Type at least 2 characters to search allergies' : 'No matching allergies found'}
                                    placeholder="Select allergy..."
                                    className="flex-1"
                                />
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (tempAllergy) {
                                            setAllergies([...new Set([...allergies, tempAllergy])]);
                                            void persistAllergyCatalogItem(tempAllergy);
                                        }
                                        setTempAllergy('');
                                    }}
                                    className="btn-primary h-[40px] px-3"
                                >
                                    <Plus size={18}/>
                                </button>
                            </div>
                            {allergySearch.searchError && <p className="text-sm font-medium text-rose-500">{allergySearch.searchError}</p>}
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {allergies.map(a => (<span key={a} className="badge-info gap-1.5 text-teal-900">{a}<button type="button" onClick={() => setAllergies(allergies.filter(x => x !== a))} className="btn-ghost px-1 py-1 text-slate-300 hover:bg-transparent hover:text-red-500"><X size={12}/></button></span>))}
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label className="field-label">Ongoing Long-term Conditions</label>
                            <div className="flex gap-2">
                                <SearchableSelect
                                    options={chronicSearch.options}
                                    value={tempCondition}
                                    onChange={setTempCondition}
                                    allowCustom={true}
                                    onCustomAdd={(v) => setLocalConditionsList(prev => [...prev, v])}
                                    onSearchTermChange={chronicSearch.setSearchTerm}
                                    isLoading={chronicSearch.isSearching}
                                    emptyMessage={chronicSearch.searchTerm.trim().length < 2 ? 'Type at least 2 characters to search chronic conditions' : 'No matching conditions found'}
                                    placeholder="Select condition..."
                                    className="flex-1"
                                />
                                <button type="button" onClick={() => { if(tempCondition) setChronicConditions([...new Set([...chronicConditions, tempCondition])]); setTempCondition(''); }} className="btn-primary h-[40px] px-3"><Plus size={18}/></button>
                            </div>
                            {chronicSearch.searchError && <p className="text-sm font-medium text-rose-500">{chronicSearch.searchError}</p>}
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {chronicConditions.map(c => (<span key={c} className="badge-info gap-1.5 text-teal-900">{c}<button type="button" onClick={() => setChronicConditions(chronicConditions.filter(x => x !== c))} className="btn-ghost px-1 py-1 text-slate-300 hover:bg-transparent hover:text-red-500"><X size={12}/></button></span>))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div className="space-y-8">
                {config.visibleClerkingFields.socialLifestyleHistory && (
                    <div>
                        <div className="flex justify-between items-center mb-2">
                            <label className="field-label block">History of Presenting Complaint</label>
                            <button 
                                type="button"
                                onClick={() => setSocialLifestyleHistory('Patient reports gradual onset of symptoms, no previous similar episodes.')}
                                className="btn-ghost px-2 py-2 text-teal-600 hover:bg-teal-50"
                            >
                                Normal
                            </button>
                        </div>
                        <textarea 
                            className="field-input h-32 w-full p-4 text-sm" 
                            placeholder="Onset, duration, progression..." 
                            value={socialLifestyleHistory} 
                            onChange={e => setSocialLifestyleHistory(e.target.value)} 
                        />
                    </div>
                )}
                <div className="space-y-2">
                    <label className="field-label">Family Medical History</label>
                    <div className="flex gap-2">
                        <SearchableSelect
                            options={familySearch.options}
                            value={tempFH}
                            onChange={setTempFH}
                            allowCustom={true}
                            onCustomAdd={(v) => setLocalFHList(prev => [...prev, v])}
                            onSearchTermChange={familySearch.setSearchTerm}
                            isLoading={familySearch.isSearching}
                            emptyMessage={familySearch.searchTerm.trim().length < 2 ? 'Type at least 2 characters to search family history' : 'No matching family history found'}
                            placeholder="Select illness..."
                            className="flex-1"
                        />
                        <button type="button" onClick={() => { if(tempFH) setFamilyHistory([...new Set([...familyHistory, tempFH])]); setTempFH(''); }} className="btn-primary h-[40px] px-3"><Plus size={18}/></button>
                    </div>
                    {familySearch.searchError && <p className="text-sm font-medium text-rose-500">{familySearch.searchError}</p>}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                        {familyHistory.map(fh => (<span key={fh} className="badge-muted gap-1.5">{fh}<button type="button" onClick={() => setFamilyHistory(familyHistory.filter(x => x !== fh))} className="btn-ghost px-1 py-1 text-slate-300 hover:bg-transparent hover:text-red-500"><X size={12}/></button></span>))}
                    </div>
                </div>
            </div>
        </div>
    );
};

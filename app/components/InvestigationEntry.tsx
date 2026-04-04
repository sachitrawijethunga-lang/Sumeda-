
import React, { useState, useMemo } from 'react';
import { InvestigationResult, AdminConfig } from '../types';
import { INVESTIGATION_TEMPLATES, INVESTIGATION_CATALOG } from '../constants';
import { FlaskConical, Trash2, Plus, ClipboardList } from 'lucide-react';
import { SearchableSelect } from './SearchableSelect';
import { useOpenmrsConceptSearch } from '../hooks/useOpenmrsConceptSearch';

interface InvestigationEntryProps {
    investigationResults: InvestigationResult[];
    setInvestigationResults: (results: InvestigationResult[]) => void;
    config: AdminConfig;
}

export const InvestigationEntry: React.FC<InvestigationEntryProps> = ({ 
    investigationResults, 
    setInvestigationResults, 
    config 
}) => {
    const [selectedTest, setSelectedTest] = useState('');
    const [testValue, setTestValue] = useState('');
    const [conductedDate, setConductedDate] = useState(() => new Date().toISOString().split('T')[0]);
    const [templateValues, setTemplateValues] = useState<Record<string, string>>({});
    const [entryError, setEntryError] = useState<string | null>(null);

    const allowedInvestigations = useMemo(() => {
        const fromConfig = Array.isArray(config.investigationCatalog) ? config.investigationCatalog : [];
        return Array.from(new Set([...INVESTIGATION_CATALOG, ...fromConfig].map(item => item.trim()).filter(Boolean)));
    }, [config.investigationCatalog]);

    const allowedInvestigationSet = useMemo(() => new Set(allowedInvestigations), [allowedInvestigations]);
    const {
        searchTerm,
        setSearchTerm,
        options: investigationOptions,
        isSearching,
        searchError,
    } = useOpenmrsConceptSearch({
        searchEndpoint: '/api/openmrs/concepts/tests/search',
        baseOptions: allowedInvestigations,
        failureLabel: 'Investigation search failed',
    });

    const validateInvestigationValue = (value: string, fieldName: string) => {
        const normalized = value.trim();
        if (!normalized) {
            return `${fieldName} is required.`;
        }
        if (normalized.length > 120) {
            return `${fieldName} is too long.`;
        }
        return null;
    };

    const activeTemplate = useMemo(() => {
        return INVESTIGATION_TEMPLATES.find(t => t.name === selectedTest);
    }, [selectedTest]);

    const deriveMainTestGroup = (rawTest: string) => {
        const normalized = (rawTest || '').trim();
        if (!normalized) return 'Individual Tests';
        const separators = [' - ', ' – ', ': '];
        for (const separator of separators) {
            if (normalized.includes(separator)) {
                return normalized.split(separator)[0].trim() || 'Individual Tests';
            }
        }
        return 'Individual Tests';
    };

    const addLabResult = () => {
        setEntryError(null);
        if (!selectedTest) {
            setEntryError('Please select an investigation test.');
            return;
        }

        if (!allowedInvestigationSet.has(selectedTest)) {
            setEntryError('Please select a valid investigation from the approved catalog.');
            return;
        }

        if (activeTemplate) {
            for (const field of activeTemplate.fields) {
                const value = templateValues[field.name] || '';
                const issue = validateInvestigationValue(value, field.name);
                if (issue) {
                    setEntryError(issue);
                    return;
                }
            }

            const newResults: InvestigationResult[] = activeTemplate.fields.map(f => ({
                testName: f.name,
                groupName: activeTemplate.name,
                value: templateValues[f.name] || '',
                unit: f.unit,
                date: new Date().toISOString(),
                conductedDate,
                isAbnormal: false
            })).filter(r => r.value !== '');

            if (newResults.length === 0) return;
            setInvestigationResults([...investigationResults, ...newResults]);
            setTemplateValues({});
        } else {
            const issue = validateInvestigationValue(testValue, selectedTest);
            if (issue) {
                setEntryError(issue);
                return;
            }
            const newResult: InvestigationResult = {
                testName: selectedTest,
                groupName: deriveMainTestGroup(selectedTest),
                value: testValue,
                date: new Date().toISOString(),
                conductedDate,
                isAbnormal: false
            };
            setInvestigationResults([...investigationResults, newResult]);
            setTestValue('');
        }
        setSelectedTest('');
    };

    const removeLabResult = (index: number) => {
        setInvestigationResults(investigationResults.filter((_, i) => i !== index));
    };

    const removeGroupedResults = (groupName: string) => {
        setInvestigationResults(investigationResults.filter(r => r.groupName !== groupName));
    };

    const groupedResults = useMemo(() => {
        const groups: Record<string, InvestigationResult[]> = {};
        investigationResults.forEach(r => {
            const key = r.groupName || 'Individual Tests';
            if (!groups[key]) groups[key] = [];
            groups[key].push(r);
        });
        return groups;
    }, [investigationResults]);

    return (
        <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
            <h3 className="text-xs font-black text-teal-700 mb-8 border-b border-slate-50 pb-4 flex items-center gap-2 uppercase tracking-widest">
                <FlaskConical size={20} /> Patient Investigations (Brought)
            </h3>
            <div className="flex flex-col gap-6 mb-8">
                {entryError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                        {entryError}
                    </div>
                )}
                <div className="w-full">
                    <label className="block text-[10px] font-black text-slate-400 uppercase mb-2 tracking-widest">Select Investigation</label>
                    <SearchableSelect 
                        options={investigationOptions}
                        value={selectedTest}
                        onChange={setSelectedTest}
                        allowCustom={false}
                        onSearchTermChange={setSearchTerm}
                        isLoading={isSearching}
                        emptyMessage={searchTerm.trim().length < 2 ? 'Type at least 2 characters to search investigations' : 'No matching investigations found'}
                        placeholder="Search test (e.g. FBC, Lipid Profile...)"
                    />
                </div>
                {searchError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                        {searchError}
                    </div>
                )}

                <div className="w-full md:w-72">
                    <label className="block text-[10px] font-black text-slate-400 uppercase mb-2 tracking-widest">Date Conducted</label>
                    <input
                        type="date"
                        className="w-full border-2 border-slate-100 rounded-2xl p-3 h-[48px] focus:ring-4 focus:ring-teal-50 outline-none transition-all font-bold text-slate-700"
                        value={conductedDate}
                        onChange={(e) => setConductedDate(e.target.value)}
                        max={new Date().toISOString().split('T')[0]}
                    />
                </div>

                {activeTemplate ? (
                    <div className="bg-slate-50 p-6 rounded-3xl border border-slate-100 animate-in zoom-in-95 duration-200">
                        <div className="flex items-center gap-2 mb-4">
                            <ClipboardList size={18} className="text-teal-600" />
                            <h4 className="text-xs font-black text-slate-700 uppercase tracking-widest">{activeTemplate.name} Template</h4>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {activeTemplate.fields.map(field => (
                                <div key={field.name} className="space-y-1">
                                    <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">{field.name} {field.unit && `(${field.unit})`}</label>
                                    <input 
                                        type="text"
                                        className="w-full border-2 border-white rounded-xl p-2 text-sm font-bold outline-none focus:border-teal-500 transition-all shadow-sm"
                                        value={templateValues[field.name] || ''}
                                        onChange={e => setTemplateValues({...templateValues, [field.name]: e.target.value})}
                                    />
                                </div>
                            ))}
                        </div>
                        <div className="mt-6 flex justify-end">
                            <button 
                                type="button" 
                                onClick={addLabResult}
                                className="bg-teal-600 text-white px-8 py-3 rounded-2xl font-black shadow-lg hover:bg-teal-700 transition-all active:scale-95 flex items-center gap-2"
                            >
                                <Plus size={18} /> Add {activeTemplate.name}
                            </button>
                        </div>
                    </div>
                ) : selectedTest ? (
                    <div className="flex flex-col md:flex-row gap-4 animate-in slide-in-from-top-2 duration-200">
                        <div className="flex-1">
                            <label className="block text-[10px] font-black text-slate-400 uppercase mb-2 tracking-widest">Result / Value</label>
                            <input 
                                type="text" 
                                className="w-full border-2 border-slate-100 rounded-2xl p-3 h-[48px] focus:ring-4 focus:ring-teal-50 outline-none transition-all font-bold text-slate-700" 
                                placeholder="e.g. 110 mg/dL" 
                                value={testValue} 
                                onChange={e => setTestValue(e.target.value)} 
                            />
                        </div>
                        <div className="flex items-end">
                            <button 
                                type="button" 
                                onClick={addLabResult} 
                                className="bg-teal-600 text-white p-3 rounded-2xl hover:bg-teal-700 flex items-center justify-center gap-2 px-8 h-[48px] font-black shadow-lg transition-all active:scale-95"
                            >
                                <Plus size={18} /> Record
                            </button>
                        </div>
                    </div>
                ) : null}
            </div>

            <div className="space-y-6">
                {Object.entries(groupedResults).map(([group, results]) => (
                    <div key={group} className="space-y-3">
                        <div className="flex justify-between items-center border-b border-slate-50 pb-1">
                            <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{group}</h4>
                            {group !== 'Individual Tests' && (
                                <button type="button" onClick={() => removeGroupedResults(group)} className="text-[9px] font-black text-red-400 uppercase hover:text-red-600 transition-colors">Remove Group</button>
                            )}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {(results as InvestigationResult[]).map((res, idx) => (
                                <div key={idx} className="flex justify-between items-center p-4 bg-slate-50 rounded-2xl border border-slate-100 group hover:bg-white hover:shadow-md transition-all">
                                    <div>
                                        <div className="font-black text-slate-400 text-[8px] uppercase tracking-widest mb-0.5">{res.testName}</div>
                                        <div className="text-sm font-black text-teal-700 tracking-tight">{res.value} <span className="text-[10px] text-slate-400 font-medium">{res.unit}</span></div>
                                        <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-1">Conducted: {(res.conductedDate || res.date || '').split('T')[0]}</div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button 
                                            type="button" 
                                            onClick={() => {
                                                const newResults = [...investigationResults];
                                                newResults[investigationResults.indexOf(res)].isAbnormal = !res.isAbnormal;
                                                setInvestigationResults(newResults);
                                            }}
                                            className={`text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded-md transition-colors ${res.isAbnormal ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'}`}
                                        >
                                            {res.isAbnormal ? 'Abnormal' : 'Normal'}
                                        </button>
                                        <button type="button" onClick={() => removeLabResult(investigationResults.indexOf(res))} className="text-slate-200 hover:text-red-500 transition-colors p-1">
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
                {investigationResults.length === 0 && (
                    <div className="py-16 text-center text-slate-300 italic text-sm border-2 border-dashed border-slate-100 rounded-3xl">
                        No investigations recorded for this session.
                    </div>
                )}
            </div>
        </div>
    );
};

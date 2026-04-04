
import React, { useState, useEffect } from 'react';
import { DrugGroup, DrugGroupMedication, AdminConfig, Medication } from '../types';
import { Plus, Trash2 } from 'lucide-react';
import { FREQUENCY_OPTIONS } from '../constants';
import { SearchableSelect } from './SearchableSelect';

interface DrugGroupsConfigProps {
    config: AdminConfig;
    onSave: (config: AdminConfig) => void;
    drugStocks: Medication[];
}

export const DrugGroupsConfig: React.FC<DrugGroupsConfigProps> = ({ config, onSave, drugStocks }) => {
    const [newGroupName, setNewGroupName] = useState('');
    const [localFormulary, setLocalFormulary] = useState<Medication[]>([]);
    const [remoteDrugOptions, setRemoteDrugOptions] = useState<string[]>([]);
    const [isSearchingRemoteDrugs, setIsSearchingRemoteDrugs] = useState(false);

    useEffect(() => {
        if (drugStocks && drugStocks.length > 0) {
            setLocalFormulary(drugStocks);
        }
    }, [drugStocks]);

    const dynamicMedicationOptions = React.useMemo(() => {
        return Array.from(new Set([
            ...localFormulary.map(d => `${d.name} ${d.strength}`.trim()),
            ...remoteDrugOptions,
        ]))
            .map((item) => item.trim())
            .filter(Boolean)
            .sort();
    }, [localFormulary, remoteDrugOptions]);

    const fetchRemoteDrugOptions = React.useCallback(async (term: string) => {
        const needle = term.trim();
        if (needle.length < 2) {
            setRemoteDrugOptions([]);
            return;
        }

        setIsSearchingRemoteDrugs(true);
        try {
            const response = await fetch(`/api/inventory/formulary?q=${encodeURIComponent(needle)}&limit=25`, {
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error(`Failed to search drugs (${response.status})`);
            }

            const payload = await response.json();
            const options: string[] = Array.isArray(payload?.data)
                ? payload.data
                    .map((item: any) => String(item?.display || item?.genericName || '').trim())
                    .filter((value: string) => value.length > 0)
                : [];

            setRemoteDrugOptions(Array.from(new Set(options)).slice(0, 50));
        } catch {
            setRemoteDrugOptions([]);
        } finally {
            setIsSearchingRemoteDrugs(false);
        }
    }, []);

    const inferStrength = (label: string) => {
        const match = label.match(/(\d+(?:\.\d+)?\s?(?:mg|g|mcg|ml|iu|units?))/i);
        return match ? match[1].replace(/\s+/g, '') : '-';
    };

    const inferForm = (label: string) => {
        const normalized = label.toLowerCase();
        if (normalized.includes('tablet')) return 'Tablet';
        if (normalized.includes('capsule')) return 'Capsule';
        if (normalized.includes('syrup')) return 'Syrup';
        if (normalized.includes('injection')) return 'Injection';
        return 'Tablet';
    };

    const addGroup = () => {
        if (!newGroupName) return;
        onSave({
            ...config,
            drugGroups: [...(config.drugGroups || []), { id: Date.now().toString(), name: newGroupName, medications: [] }]
        });
        setNewGroupName('');
    };

    const removeGroup = (id: string) => {
        onSave({
            ...config,
            drugGroups: (config.drugGroups || []).filter(g => g.id !== id)
        });
    };

    const updateGroup = (id: string, updates: Partial<DrugGroup>) => {
        onSave({
            ...config,
            drugGroups: (config.drugGroups || []).map(g => g.id === id ? { ...g, ...updates } : g)
        });
    };

    const addMedToGroup = (groupId: string) => {
        const group = (config.drugGroups || []).find(g => g.id === groupId);
        if (!group) return;
        const newMed: DrugGroupMedication = {
            medicationName: '',
            form: 'Tablet',
            strength: '-',
            dosageValue: 1,
            frequency: 'BD',
            frequencyValue: 2,
            durationValue: 3,
            durationUnit: 'Days',
            instructions: 'After meals'
        };
        updateGroup(groupId, { medications: [...(group.medications || []), newMed] });
    };

    const removeMedFromGroup = (groupId: string, medIndex: number) => {
        const group = (config.drugGroups || []).find(g => g.id === groupId);
        if (!group) return;
        const newMeds = [...(group.medications || [])];
        newMeds.splice(medIndex, 1);
        updateGroup(groupId, { medications: newMeds });
    };

    const updateMedInGroup = (groupId: string, medIndex: number, updates: Partial<DrugGroupMedication>) => {
        const group = (config.drugGroups || []).find(g => g.id === groupId);
        if (!group) return;
        const newMeds = [...(group.medications || [])];
        newMeds[medIndex] = { ...newMeds[medIndex], ...updates };
        updateGroup(groupId, { medications: newMeds });
    };

    return (
        <div className="space-y-6">
            <div className="flex gap-3">
                <input 
                    type="text" 
                    placeholder="New Group Name (e.g., Fever)" 
                    className="flex-1 bg-white border border-slate-200 rounded-2xl px-4 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-teal-500"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                        }
                    }}
                />
                <button 
                    type="button"
                    onClick={addGroup}
                    className="px-6 bg-teal-600 text-white rounded-2xl font-black shadow-lg hover:bg-teal-700 transition-all active:scale-95 flex items-center gap-2"
                >
                    <Plus size={18} /> Add Group
                </button>
            </div>

            <div className="space-y-4">
                {(config.drugGroups || []).map(group => (
                    <div key={group.id} className="bg-slate-50/50 border border-slate-200 rounded-[32px] p-6">
                        <div className="flex justify-between items-center mb-4">
                            <input 
                                type="text" 
                                className="bg-transparent text-lg font-black text-slate-800 uppercase tracking-tight outline-none focus:border-b-2 border-teal-500"
                                value={group.name}
                                onChange={(e) => updateGroup(group.id, { name: e.target.value })}
                            />
                            <button type="button" onClick={() => removeGroup(group.id)} className="text-red-400 hover:text-red-600 transition-colors">
                                <Trash2 size={20} />
                            </button>
                        </div>

                        <div className="space-y-3">
                            {(group.medications || []).map((med, idx) => (
                                <div key={idx} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
                                    <div className="md:col-span-2">
                                        <label className="text-[10px] font-black text-slate-400 uppercase mb-1 block">Medication</label>
                                        <SearchableSelect 
                                            options={dynamicMedicationOptions} 
                                            value={med.strength !== '-' ? `${med.medicationName} ${med.strength}` : med.medicationName} 
                                            onChange={(val) => {
                                                const drug = localFormulary.find(d => `${d.name} ${d.strength}` === val);
                                                const nextStrength = drug?.strength || inferStrength(val);
                                                const nextMedicationName = drug?.name || val.replace(nextStrength === '-' ? '' : nextStrength, '').trim() || val;
                                                updateMedInGroup(group.id, idx, { 
                                                    medicationName: nextMedicationName,
                                                    strength: nextStrength,
                                                    form: drug?.form || inferForm(val),
                                                });
                                            }} 
                                            onSearchTermChange={fetchRemoteDrugOptions}
                                            isLoading={isSearchingRemoteDrugs}
                                            emptyMessage="Type at least 2 characters to search dynamic drug catalog"
                                            placeholder="Select drug..."
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-400 uppercase mb-1 block">Dosage (Qty)</label>
                                        <input 
                                            type="number" 
                                            min="0.1"
                                            step="0.1"
                                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold"
                                            value={med.dosageValue}
                                            onChange={(e) => updateMedInGroup(group.id, idx, { dosageValue: parseFloat(e.target.value) || 0 })}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black text-slate-400 uppercase mb-1 block">Freq</label>
                                        <select 
                                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold"
                                            value={med.frequency}
                                            onChange={(e) => {
                                                const freq = FREQUENCY_OPTIONS.find(f => f.value === e.target.value);
                                                updateMedInGroup(group.id, idx, { frequency: e.target.value, frequencyValue: freq?.multiplier || 1 });
                                            }}
                                        >
                                            {FREQUENCY_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                                        </select>
                                    </div>
                                    <div className="flex gap-1">
                                        <div className="flex-1">
                                            <label className="text-[10px] font-black text-slate-400 uppercase mb-1 block">Dur</label>
                                            <input 
                                                type="number" 
                                                min="1"
                                                step="1"
                                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold"
                                                value={med.durationValue}
                                                onChange={(e) => updateMedInGroup(group.id, idx, { durationValue: parseInt(e.target.value) || 0 })}
                                            />
                                        </div>
                                        <div className="flex-1">
                                            <label className="text-[10px] font-black text-slate-400 uppercase mb-1 block">Unit</label>
                                            <select 
                                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold"
                                                value={med.durationUnit}
                                                onChange={(e) => updateMedInGroup(group.id, idx, { durationUnit: e.target.value as any })}
                                            >
                                                <option>Days</option>
                                                <option>Weeks</option>
                                                <option>Months</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <button type="button" onClick={() => removeMedFromGroup(group.id, idx)} className="p-2 text-red-400 hover:text-red-600 transition-colors">
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                    <div className="md:col-span-6">
                                        <label className="text-[10px] font-black text-slate-400 uppercase mb-1 block">Instructions</label>
                                        <input 
                                            type="text" 
                                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold"
                                            value={med.instructions}
                                            onChange={(e) => updateMedInGroup(group.id, idx, { instructions: e.target.value })}
                                        />
                                    </div>
                                </div>
                            ))}
                            <button 
                                type="button"
                                onClick={() => addMedToGroup(group.id)}
                                className="w-full py-3 border-2 border-dashed border-slate-200 rounded-2xl text-slate-400 font-black text-[10px] uppercase tracking-widest hover:border-teal-500 hover:text-teal-600 transition-all flex items-center justify-center gap-2"
                            >
                                <Plus size={14} /> Add Medication to Group
                            </button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

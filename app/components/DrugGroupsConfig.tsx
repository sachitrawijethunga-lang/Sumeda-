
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
                    className="field-input flex-1 bg-white px-4 py-2 text-sm font-semibold"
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
                    className="btn-primary px-6"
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
                                className="bg-transparent text-lg font-black tracking-tight text-slate-800 outline-none focus:border-b-2 border-teal-500"
                                value={group.name}
                                onChange={(e) => updateGroup(group.id, { name: e.target.value })}
                            />
                            <button type="button" onClick={() => removeGroup(group.id)} className="btn-ghost px-2 py-2 text-red-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${group.name}`}>
                                <Trash2 size={20} />
                            </button>
                        </div>

                        <div className="space-y-3">
                            {(group.medications || []).map((med, idx) => (
                                <div key={idx} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
                                    <div className="md:col-span-2">
                                        <label className="field-label">Medication</label>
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
                                        <label className="field-label">Dosage (Qty)</label>
                                        <input 
                                            type="number" 
                                            min="0.1"
                                            step="0.1"
                                            className="field-input w-full bg-slate-50 px-3 py-1.5 text-sm font-semibold"
                                            value={med.dosageValue}
                                            onChange={(e) => updateMedInGroup(group.id, idx, { dosageValue: parseFloat(e.target.value) || 0 })}
                                        />
                                    </div>
                                    <div>
                                        <label className="field-label">Frequency</label>
                                        <select 
                                            className="field-input w-full bg-slate-50 px-3 py-1.5 text-sm font-semibold"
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
                                            <label className="field-label">Duration</label>
                                            <input 
                                                type="number" 
                                                min="1"
                                                step="1"
                                                className="field-input w-full bg-slate-50 px-3 py-1.5 text-sm font-semibold"
                                                value={med.durationValue}
                                                onChange={(e) => updateMedInGroup(group.id, idx, { durationValue: parseInt(e.target.value) || 0 })}
                                            />
                                        </div>
                                        <div className="flex-1">
                                            <label className="field-label">Unit</label>
                                            <select 
                                                className="field-input w-full bg-slate-50 px-3 py-1.5 text-sm font-semibold"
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
                                        <button type="button" onClick={() => removeMedFromGroup(group.id, idx)} className="btn-ghost px-2 py-2 text-red-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove medication ${med.medicationName || idx + 1}`}>
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                    <div className="md:col-span-6">
                                        <label className="field-label">Instructions</label>
                                        <input 
                                            type="text" 
                                            className="field-input w-full bg-slate-50 px-3 py-1.5 text-sm font-semibold"
                                            value={med.instructions}
                                            onChange={(e) => updateMedInGroup(group.id, idx, { instructions: e.target.value })}
                                        />
                                    </div>
                                </div>
                            ))}
                            <button 
                                type="button"
                                onClick={() => addMedToGroup(group.id)}
                                className="btn-ghost w-full justify-center border-2 border-dashed border-slate-200 py-3 text-slate-500 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-600"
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

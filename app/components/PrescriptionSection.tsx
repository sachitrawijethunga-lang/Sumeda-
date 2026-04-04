
import React from 'react';
import { Pill as PillIcon, Clock, X, AlertTriangle } from 'lucide-react';
import { Prescription, AdminConfig, Medication, DrugGroup, Visit } from '../types';
import { SearchableSelect } from './SearchableSelect';
import { FREQUENCY_OPTIONS } from '../constants';
import { silentFetch } from '../utils/silentFetch';

const UUID_SUFFIX_PATTERN = /\s*\((?=[^)]*[0-9a-f])(?=[^)]*(?:-|\.{3}|[0-9a-f]{6,}))[^)]*\)\s*$/i;
const stripUuidSuffix = (label: string) => label.replace(UUID_SUFFIX_PATTERN, '').trim();

interface PrescriptionSectionProps {
    prescriptions: Prescription[];
    setPrescriptions: React.Dispatch<React.SetStateAction<Prescription[]>>;
    config: AdminConfig;
    lastPrescriptionVisit: Visit | null;
    handleRepeatLastRx: () => void;
    addDrugGroup: (group: DrugGroup) => void;
    localFormulary: Medication[];
    setLocalFormulary: React.Dispatch<React.SetStateAction<Medication[]>>;
    selectedDrugName: string;
    setSelectedDrugName: (val: string) => void;
    rxConfig: any;
    setRxConfig: (val: any) => void;
    addPrescription: () => void;
    allergies?: string[];
    chronicConditions?: string[];
}

export const PrescriptionSection: React.FC<PrescriptionSectionProps> = ({
    prescriptions,
    setPrescriptions,
    config,
    lastPrescriptionVisit,
    handleRepeatLastRx,
    addDrugGroup,
    localFormulary,
    setLocalFormulary,
    selectedDrugName,
    setSelectedDrugName,
    rxConfig,
    setRxConfig,
    addPrescription,
    allergies = [],
    chronicConditions = []
}) => {

    const [interactionWarning, setInteractionWarning] = React.useState<string | null>(null);
    const [allergyCdssAlert, setAllergyCdssAlert] = React.useState<string | null>(null);
    const [pendingAllergyOverride, setPendingAllergyOverride] = React.useState(false);
    const [isSearchingDrugs, setIsSearchingDrugs] = React.useState(false);
    const [remoteDrugOptions, setRemoteDrugOptions] = React.useState<string[]>([]);

    const fetchLocalDrugOptions = React.useCallback(async (term: string) => {
        const needle = term.trim();
        if (needle.length < 2) {
            setRemoteDrugOptions([]);
            return;
        }
        setIsSearchingDrugs(true);
        try {
            const response = await silentFetch(`/api/inventory/formulary?q=${encodeURIComponent(needle)}&limit=25`, { credentials: 'include' });
            if (response.ok) {
                const payload = await response.json();
                const opts = Array.isArray(payload?.data)
                    ? payload.data
                        .map((item: any) => stripUuidSuffix(String(item?.genericName || item?.display || '').trim()))
                        .filter((value: string) => value.length > 0)
                    : [];
                setRemoteDrugOptions(Array.from(new Set<string>(opts)).slice(0, 50));
            }
        } catch {
            setRemoteDrugOptions([]);
        } finally {
            setIsSearchingDrugs(false);
        }
    }, []);

    const combinedOptions = Array.from(new Set([
        ...(localFormulary || []).map(d => stripUuidSuffix(`${d.name} ${d.strength}`.trim())),
        ...remoteDrugOptions
    ].filter(Boolean))).sort();


    const stripStrengthFromLabel = (label: string) => (
        label
            .replace(/\b\d+(?:\.\d+)?\s?(?:mg|g|mcg|ml|iu|units?)\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim()
    );

    const hasAllergyConflict = (label: string) => {
        const normalizedDrug = label.toLowerCase();
        const normalizedGeneric = stripStrengthFromLabel(label).toLowerCase();
        const normalizedAllergies = (allergies?.map((item) => String(item || '').toLowerCase().trim()) || []).filter(Boolean);

        const classKeywords = [
            ['penicillin', 'amoxicillin', 'ampicillin', 'flucloxacillin', 'co-amoxiclav'],
            ['nsaid', 'aspirin', 'ibuprofen', 'diclofenac', 'naproxen', 'mefenamic'],
            ['sulfa', 'sulfamethoxazole', 'sulfadiazine'],
        ];

        const directMatch = normalizedAllergies.some((entry) => (
            normalizedDrug.includes(entry) ||
            (normalizedGeneric.length > 0 && entry.includes(normalizedGeneric)) ||
            (normalizedGeneric.length > 0 && normalizedGeneric.includes(entry))
        ));

        if (directMatch) {
            return true;
        }

        return classKeywords.some((group) => {
            const allergyMentionsClass = normalizedAllergies.some((entry) => group.some((term) => entry.includes(term)));
            const selectedMatchesClass = group.some((term) => normalizedDrug.includes(term) || normalizedGeneric.includes(term));
            return allergyMentionsClass && selectedMatchesClass;
        });
    };

    const issuePrescriptionWithInteractionChecks = () => {
        const selectedLabel = selectedDrugName.trim();
        if (!selectedLabel) {
            return;
        }

        const normalizedDrug = selectedLabel.toLowerCase();
        const normalizedAllergies = (allergies || []).map(item => item.toLowerCase());
        const normalizedConditions = (chronicConditions || []).map(item => item.toLowerCase());

        const categoryWarnings: string[] = [];

        const addCategoryWarning = (category: 'HIGH' | 'MODERATE', message: string) => {
            categoryWarnings.push(`[${category}] ${message}`);
        };

        if (
            normalizedAllergies.some(a => a.includes('penicillin')) &&
            ['amoxicillin', 'ampicillin', 'flucloxacillin', 'penicillin'].some(keyword => normalizedDrug.includes(keyword))
        ) {
            addCategoryWarning('HIGH', 'Possible penicillin-allergy reaction risk with selected drug.');
        }

        if (
            normalizedAllergies.some(a => a.includes('aspirin') || a.includes('nsaid')) &&
            ['aspirin', 'ibuprofen', 'diclofenac', 'naproxen', 'mefenamic'].some(keyword => normalizedDrug.includes(keyword))
        ) {
            addCategoryWarning('HIGH', 'Possible NSAID hypersensitivity based on documented allergy history.');
        }

        if (
            normalizedConditions.some(c => c.includes('asthma')) &&
            ['propranolol', 'ibuprofen', 'diclofenac', 'naproxen'].some(keyword => normalizedDrug.includes(keyword))
        ) {
            addCategoryWarning('MODERATE', 'Asthma caution: selected drug may worsen bronchospasm in sensitive patients.');
        }

        if (
            normalizedConditions.some(c => c.includes('kidney') || c.includes('renal') || c.includes('ckd')) &&
            ['ibuprofen', 'diclofenac', 'naproxen', 'mefenamic'].some(keyword => normalizedDrug.includes(keyword))
        ) {
            addCategoryWarning('MODERATE', 'Renal impairment caution: selected drug may worsen kidney function.');
        }

        if (
            normalizedConditions.some(c => c.includes('ulcer') || c.includes('gastritis')) &&
            ['aspirin', 'ibuprofen', 'diclofenac', 'naproxen', 'mefenamic'].some(keyword => normalizedDrug.includes(keyword))
        ) {
            addCategoryWarning('MODERATE', 'GI risk caution: selected drug can aggravate ulcer/gastritis symptoms.');
        }

        const existingActiveDrugs = prescriptions.filter((item) => !item.isExternalPrescription).length;
        const nextActiveDrugCount = existingActiveDrugs + (rxConfig.isExternalPrescription ? 0 : 1);

        addPrescription();

        if (nextActiveDrugCount > 1) {
            addCategoryWarning('MODERATE', 'Multiple active medications are present. Review potential interactions before finalizing.');
        }

        if (categoryWarnings.length > 0) {
            setInteractionWarning(categoryWarnings.join(' '));
            return;
        }

        setInteractionWarning(null);
    };

    const handleAddPrescriptionWithCdss = () => {
        const selectedLabel = selectedDrugName.trim();
        if (!selectedLabel) {
            return;
        }

        if (!pendingAllergyOverride && hasAllergyConflict(selectedLabel)) {
            const genericLabel = stripStrengthFromLabel(selectedLabel) || selectedLabel;
            setAllergyCdssAlert(`CDSS Alert: Patient has a recorded allergy to ${genericLabel} or related class.`);
            setPendingAllergyOverride(true);
            return;
        }

        setAllergyCdssAlert(null);
        setPendingAllergyOverride(false);
        issuePrescriptionWithInteractionChecks();
    };

    return (
        <div className="bg-teal-50/10 p-6 rounded-3xl border border-teal-100 shadow-sm">
            <div className="flex items-center justify-between mb-4">
                <h3 className="font-black text-teal-800 uppercase text-[10px] tracking-widest">Medical Prescription (Rx)</h3>
                {lastPrescriptionVisit && (
                    <button 
                        type="button"
                        onClick={handleRepeatLastRx}
                        className="flex items-center gap-2 px-3 py-1.5 bg-teal-600 text-white rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-teal-700 transition-all shadow-md active:scale-95"
                    >
                        <Clock size={12} /> Repeat Last Rx
                    </button>
                )}
            </div>
            
            {(config.drugGroups || []).length > 0 && (
                <div className="mb-6">
                    <h4 className="text-[9px] font-black uppercase text-slate-400 mb-3 tracking-widest">Prescription Templates (Drug Groups)</h4>
                    <div className="flex flex-wrap gap-2">
                        {(config.drugGroups || []).map(group => (
                            <button 
                                type="button"
                                key={group.id} 
                                onClick={() => addDrugGroup(group)}
                                className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-widest hover:border-teal-500 hover:text-teal-600 transition-all shadow-sm flex items-center gap-2 group"
                            >
                                <PillIcon size={14} className="text-slate-300 group-hover:text-teal-500" /> {group.name}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className="space-y-4">
                <SearchableSelect 
                    options={combinedOptions} 
                    value={selectedDrugName} 
                    onChange={(value) => setSelectedDrugName(stripUuidSuffix(value))} 
                    onSearchTermChange={fetchLocalDrugOptions}
                    isLoading={isSearchingDrugs}
                    placeholder="Select drug..." 
                    allowCustom={true} 
                    onCustomAdd={(n) => setLocalFormulary(prev => [...prev, { id: Date.now().toString(), name: n, form: 'Generic', strength: '-', stockQuantity: 0, purchasePrice: 0, sellingPrice: 0, expiryDate: '', active: true }])} 
                />
                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Dosage (Qty per time)</label>
                        <input 
                            type="number"
                            min="0.1"
                            step="0.1"
                            className="w-full border border-slate-200 rounded-xl p-3 text-[11px] font-black outline-none bg-white focus:ring-2 focus:ring-teal-200" 
                            value={rxConfig.dosageValue} 
                            onChange={e => setRxConfig({...rxConfig, dosageValue: parseFloat(e.target.value) || 0})} 
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Frequency</label>
                        <select 
                            className="w-full border border-slate-200 rounded-xl p-3 text-[11px] font-black outline-none bg-white focus:ring-2 focus:ring-teal-200"
                            value={rxConfig.frequency}
                            onChange={e => setRxConfig({...rxConfig, frequency: e.target.value})}
                        >
                            {FREQUENCY_OPTIONS.map(opt => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                        </select>
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Duration Value</label>
                        <input 
                            type="number"
                            min="1"
                            step="1"
                            className="w-full border border-slate-200 rounded-xl p-3 text-[11px] font-black outline-none bg-white focus:ring-2 focus:ring-teal-200" 
                            value={rxConfig.durationValue} 
                            onChange={e => setRxConfig({...rxConfig, durationValue: parseInt(e.target.value) || 0})} 
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase text-slate-400">Duration Unit</label>
                        <select 
                            className="w-full border border-slate-200 rounded-xl p-3 text-[11px] font-black outline-none bg-white focus:ring-2 focus:ring-teal-200"
                            value={rxConfig.durationUnit}
                            onChange={e => setRxConfig({...rxConfig, durationUnit: e.target.value as any})}
                        >
                            <option>Days</option>
                            <option>Weeks</option>
                            <option>Months</option>
                        </select>
                    </div>
                </div>
                <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-slate-400">Special Instructions</label>
                    <input 
                        type="text"
                        className="w-full border border-slate-200 rounded-xl p-3 text-[11px] font-black outline-none bg-white focus:ring-2 focus:ring-teal-200" 
                        placeholder="e.g. After meals, before sleep..."
                        value={rxConfig.instructions} 
                        onChange={e => setRxConfig({...rxConfig, instructions: e.target.value})} 
                    />
                </div>
                <label className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-500">
                    <input
                        type="checkbox"
                        checked={!!rxConfig.isExternalPrescription}
                        onChange={(e) => setRxConfig({ ...rxConfig, isExternalPrescription: e.target.checked })}
                        className="h-4 w-4"
                    />
                    Patient to buy outside (External Prescription)
                </label>
                <button type="button" onClick={handleAddPrescriptionWithCdss} className="w-full bg-teal-600 text-white py-4 rounded-2xl font-black shadow-xl hover:bg-teal-700 transition-all hover:scale-[1.01] active:scale-95">Issue to Prescription</button>
            </div>

            {allergyCdssAlert && (
                <div className="mt-6 bg-rose-50 border border-rose-200 rounded-2xl p-4">
                    <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="text-rose-600 mt-0.5" />
                        <div>
                            <div className="text-[10px] font-black uppercase tracking-widest text-rose-700">Critical Allergy Alert</div>
                            <div className="text-sm font-semibold text-rose-800 mt-1">{allergyCdssAlert}</div>
                        </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleAddPrescriptionWithCdss}
                            className="px-4 py-2 rounded-xl bg-rose-700 text-white text-[10px] font-black uppercase tracking-wider hover:bg-rose-800"
                        >
                            Override and Add
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setPendingAllergyOverride(false);
                                setAllergyCdssAlert(null);
                            }}
                            className="px-4 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-[10px] font-black uppercase tracking-wider hover:bg-rose-100"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {interactionWarning && (
                <div className="mt-6 bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="text-amber-600 mt-0.5" />
                        <div>
                            <div className="text-[10px] font-black uppercase tracking-widest text-amber-700">Clinical Decision Support Alert</div>
                            <div className="text-sm font-semibold text-amber-800 mt-1">{interactionWarning}</div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setInteractionWarning(null)}
                        className="text-amber-500 hover:text-amber-700 transition-colors"
                        aria-label="Dismiss interaction warning"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            <div className="mt-8 space-y-3">
                <div className="flex justify-between items-center mb-2">
                    <h4 className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Active Prescription List</h4>
                    {prescriptions.length > 0 && (
                        <button 
                            type="button"
                            onClick={() => setPrescriptions([])}
                            className="text-[9px] font-black text-red-400 uppercase hover:text-red-600 transition-all"
                        >
                            Clear All
                        </button>
                    )}
                </div>
                {(prescriptions || []).map(p => (
                    <div key={p.id} className="text-sm bg-white p-4 rounded-2xl border border-teal-50 flex justify-between items-center shadow-md animate-in slide-in-from-right-2">
                        <div>
                            <div className="text-teal-900 font-black text-lg tracking-tighter uppercase">{p.medicationName}</div>
                            <div className="text-[10px] text-slate-400 font-black uppercase tracking-widest mt-0.5">
                                {p.dosage} — {p.frequency} — {p.duration}
                                {p.instructions && <span className="text-slate-500 italic ml-2">({p.instructions})</span>}
                                <span className="text-teal-600 ml-2">(Total: {p.totalQty} Units)</span>
                                {p.isExternalPrescription && <span className="text-amber-600 ml-2">(External)</span>}
                            </div>
                        </div>
                        <button type="button" onClick={() => setPrescriptions(prev => prev.filter(x => x.id !== p.id))} className="text-slate-200 hover:text-red-500 transition-all p-2">
                            <X size={20}/>
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
};

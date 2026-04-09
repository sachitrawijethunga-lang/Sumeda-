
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
    const [validationError, setValidationError] = React.useState<string | null>(null);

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
            setValidationError('Select a medication before issuing prescription.');
            return;
        }

        if (!Number.isFinite(Number(rxConfig.dosageValue)) || Number(rxConfig.dosageValue) <= 0) {
            setValidationError('Dosage must be greater than zero.');
            return;
        }

        if (!Number.isFinite(Number(rxConfig.durationValue)) || Number(rxConfig.durationValue) <= 0 || !String(rxConfig.durationUnit || '').trim()) {
            setValidationError('Duration value and duration unit are required.');
            return;
        }

        setValidationError(null);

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
                <h3 className="text-lg font-black tracking-tight text-teal-800">Medical Prescription</h3>
                {lastPrescriptionVisit && (
                    <button 
                        type="button"
                        onClick={handleRepeatLastRx}
                        className="btn-secondary px-3 py-2 text-teal-700 hover:bg-teal-50"
                    >
                        <Clock size={14} /> Repeat last Rx
                    </button>
                )}
            </div>
            
            {(config.drugGroups || []).length > 0 && (
                <div className="mb-6">
                    <h4 className="app-kicker mb-3">Prescription templates</h4>
                    <div className="flex flex-wrap gap-2">
                        {(config.drugGroups || []).map(group => (
                            <button 
                                type="button"
                                key={group.id} 
                                onClick={() => addDrugGroup(group)}
                                className="btn-secondary px-4 py-2 text-sm"
                            >
                                <PillIcon size={14} className="text-slate-400" /> {group.name}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className="space-y-4">
                {validationError && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
                        {validationError}
                    </div>
                )}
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
                        <label className="field-label">Dosage per administration</label>
                        <input 
                            type="number"
                            min="0.1"
                            step="0.1"
                            className="field-input px-3 py-3 font-semibold" 
                            value={rxConfig.dosageValue} 
                            onChange={e => setRxConfig({...rxConfig, dosageValue: parseFloat(e.target.value) || 0})} 
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="field-label">Frequency</label>
                        <select 
                            className="field-input px-3 py-3 font-semibold"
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
                        <label className="field-label">Duration value</label>
                        <input 
                            type="number"
                            min="1"
                            step="1"
                            className="field-input px-3 py-3 font-semibold" 
                            value={rxConfig.durationValue} 
                            onChange={e => setRxConfig({...rxConfig, durationValue: parseInt(e.target.value) || 0})} 
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="field-label">Duration unit</label>
                        <select 
                            className="field-input px-3 py-3 font-semibold"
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
                    <label className="field-label">Special instructions</label>
                    <input 
                        type="text"
                        className="field-input px-3 py-3 font-semibold" 
                        placeholder="e.g. After meals, before sleep..."
                        value={rxConfig.instructions} 
                        onChange={e => setRxConfig({...rxConfig, instructions: e.target.value})} 
                    />
                </div>
                <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-600">
                    <input
                        type="checkbox"
                        checked={!!rxConfig.isExternalPrescription}
                        onChange={(e) => setRxConfig({ ...rxConfig, isExternalPrescription: e.target.checked })}
                        className="h-4 w-4"
                    />
                    Patient to buy outside (External Prescription)
                </label>
                <button type="button" onClick={handleAddPrescriptionWithCdss} className="btn-primary w-full py-4">Issue to prescription</button>
            </div>

            {allergyCdssAlert && (
                <div className="mt-6 bg-rose-50 border border-rose-200 rounded-2xl p-4">
                    <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="text-rose-600 mt-0.5" />
                        <div>
                            <div className="text-sm font-semibold text-rose-700">Critical allergy alert</div>
                            <div className="text-sm font-semibold text-rose-800 mt-1">{allergyCdssAlert}</div>
                        </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleAddPrescriptionWithCdss}
                            className="btn-danger px-4 py-2"
                        >
                            Override and Add
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setPendingAllergyOverride(false);
                                setAllergyCdssAlert(null);
                            }}
                            className="btn-secondary border-rose-200 px-4 py-2 text-rose-700 hover:bg-rose-100"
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
                            <div className="text-sm font-semibold text-amber-700">Clinical decision support alert</div>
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
                    <h4 className="text-sm font-semibold text-slate-500">Active prescription list</h4>
                    {prescriptions.length > 0 && (
                        <button 
                            type="button"
                            onClick={() => setPrescriptions([])}
                            className="text-xs font-semibold text-red-500 hover:text-red-700 transition-all"
                        >
                            Clear All
                        </button>
                    )}
                </div>
                {(prescriptions || []).map(p => (
                    <div key={p.id} className="text-sm bg-white p-4 rounded-2xl border border-teal-50 flex justify-between items-center shadow-md animate-in slide-in-from-right-2">
                        <div>
                            <div className="text-lg font-black tracking-tight text-teal-900">{p.medicationName}</div>
                            <div className="mt-0.5 text-xs font-medium text-slate-500">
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


import { useState, useEffect, useMemo, useRef } from 'react';
import { Prescription, Medication, DrugGroup, Visit } from '../types';
import { FREQUENCY_OPTIONS } from '../constants';

const DRUG_MEMORY: Record<string, any> = {};
const normalizeMedicationLabel = (value: string) =>
    value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

export const usePrescription = (initialPrescriptions: Prescription[] = [], drugStocks: Medication[] = []) => {
    const [prescriptions, setPrescriptions] = useState<Prescription[]>(initialPrescriptions);
    const [selectedDrugName, setSelectedDrugName] = useState('');
    const [rxConfig, setRxConfig] = useState({ 
        dosage: '1', 
        dosageValue: 1,
        frequency: FREQUENCY_OPTIONS[2].value, // BD
        durationValue: 5,
        durationUnit: 'Days' as 'Days' | 'Weeks' | 'Months',
        instructions: 'After meals',
        isExternalPrescription: false,
    }); 
    const [localFormulary, setLocalFormulary] = useState<Medication[]>(drugStocks);
    const lastInitialSignatureRef = useRef<string | null>(null);

    const initialPrescriptionSignature = useMemo(
        () => JSON.stringify(
            (initialPrescriptions || []).map((item) => ({
                medicationName: item.medicationName,
                strength: item.strength,
                form: item.form,
                dosageValue: item.dosageValue,
                frequency: item.frequency,
                durationValue: item.durationValue,
                durationUnit: item.durationUnit,
                instructions: item.instructions,
                totalQty: item.totalQty,
                isExternalPrescription: item.isExternalPrescription,
            }))
        ),
        [initialPrescriptions]
    );

    useEffect(() => {
        if (lastInitialSignatureRef.current === initialPrescriptionSignature) {
            return;
        }

        lastInitialSignatureRef.current = initialPrescriptionSignature;
        setPrescriptions(initialPrescriptions);
        setSelectedDrugName('');
    }, [initialPrescriptions, initialPrescriptionSignature]);

    useEffect(() => {
        setLocalFormulary(drugStocks.filter(drug => drug.active !== false));
    }, [drugStocks]);

    useEffect(() => {
        if (selectedDrugName && DRUG_MEMORY[selectedDrugName]) {
            setRxConfig(prev => ({ ...prev, ...DRUG_MEMORY[selectedDrugName] }));
        }
    }, [selectedDrugName]);

    const addPrescription = () => {
        if(!selectedDrugName) return;
        const normalizedSelection = normalizeMedicationLabel(selectedDrugName);
        let drug = localFormulary.find(d => `${d.name} ${d.strength}` === selectedDrugName);

        if (!drug) {
            const rankedMatches = localFormulary
                .filter((candidate) => candidate.active !== false)
                .map((candidate) => {
                    const nameStrengthLabel = `${candidate.name} ${candidate.strength}`.trim();
                    const normalizedName = normalizeMedicationLabel(candidate.name || '');
                    const normalizedNameStrength = normalizeMedicationLabel(nameStrengthLabel);
                    const exactLabelMatch = normalizedNameStrength === normalizedSelection ? 4 : 0;
                    const exactNameMatch = normalizedName === normalizedSelection ? 3 : 0;
                    const looseMatch = (
                        normalizedNameStrength.includes(normalizedSelection) ||
                        normalizedSelection.includes(normalizedName)
                    ) ? 2 : 0;
                    const hasStrength = candidate.strength && candidate.strength !== '-' ? 1 : 0;

                    return {
                        candidate,
                        score: exactLabelMatch + exactNameMatch + looseMatch + hasStrength,
                    };
                })
                .filter((entry) => entry.score > 0)
                .sort((left, right) => right.score - left.score);

            drug = rankedMatches[0]?.candidate;
        }
        
        const freqOpt = FREQUENCY_OPTIONS.find(f => f.value === rxConfig.frequency);
        const freqMult = freqOpt ? freqOpt.multiplier : 1;
        
        let unitMult = 1;
        if (rxConfig.durationUnit === 'Weeks') unitMult = 7;
        if (rxConfig.durationUnit === 'Months') unitMult = 30;

        const totalQty = rxConfig.dosageValue * freqMult * rxConfig.durationValue * unitMult;

        // Smart dosage calculation in mg/g/mcg
        let displayDosage = `${rxConfig.dosageValue} ${drug?.form || 'Unit'}(s)`;
        if (drug && drug.strength && drug.strength !== '-') {
            const strengthMatch = drug.strength.match(/^(\d+)(mg|g|mcg)$/i);
            if (strengthMatch) {
                let sVal = parseFloat(strengthMatch[1]) * rxConfig.dosageValue;
                let sUnit = strengthMatch[2];
                
                // Convert 1000mg to 1g
                if (sUnit.toLowerCase() === 'mg' && sVal >= 1000) {
                    sVal = sVal / 1000;
                    sUnit = 'g';
                }
                
                displayDosage = `${sVal}${sUnit}`;
            }
        }

        const newRx: Prescription = { 
            id: Date.now().toString(), 
            medicationName: drug ? drug.name : selectedDrugName, 
            form: drug ? drug.form : 'Generic', 
            strength: drug ? drug.strength : '-',
            dosage: displayDosage, 
            dosageValue: rxConfig.dosageValue,
            frequency: rxConfig.frequency, 
            frequencyValue: freqMult,
            duration: `${rxConfig.durationValue} ${rxConfig.durationUnit}`, 
            durationValue: rxConfig.durationValue,
            durationUnit: rxConfig.durationUnit,
            instructions: rxConfig.instructions,
            isExternalPrescription: !!rxConfig.isExternalPrescription,
            totalQty: totalQty
        };

        setPrescriptions(prev => [...prev, newRx]);
        
        // Remember settings for this drug
        DRUG_MEMORY[selectedDrugName] = { ...rxConfig };

        setSelectedDrugName('');
        setRxConfig({ 
            dosage: '1', 
            dosageValue: 1,
            frequency: FREQUENCY_OPTIONS[2].value, 
            durationValue: 5,
            durationUnit: 'Days',
            instructions: 'After meals',
            isExternalPrescription: false,
        });
    };

    const addDrugGroup = (group: DrugGroup) => {
        const newPrescriptions: Prescription[] = group.medications.map(med => {
            let unitMult = 1;
            if (med.durationUnit === 'Weeks') unitMult = 7;
            if (med.durationUnit === 'Months') unitMult = 30;
            
            const totalQty = med.dosageValue * med.frequencyValue * med.durationValue * unitMult;
            
            return {
                id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
                medicationName: med.medicationName,
                form: med.form,
                strength: med.strength || '-',
                dosage: `${med.dosageValue} ${med.form}(s)`,
                dosageValue: med.dosageValue,
                frequency: med.frequency,
                frequencyValue: med.frequencyValue,
                duration: `${med.durationValue} ${med.durationUnit}`,
                durationValue: med.durationValue,
                durationUnit: med.durationUnit,
                instructions: med.instructions,
                isExternalPrescription: false,
                totalQty: totalQty
            };
        });
        setPrescriptions(prev => [...prev, ...newPrescriptions]);
    };

    const handleRepeatLastRx = (lastPrescriptionVisit: Visit | null) => {
        if (lastPrescriptionVisit?.prescriptions) {
            const repeated = lastPrescriptionVisit.prescriptions.map(p => ({
                ...p,
                id: Date.now().toString() + Math.random().toString(36).substr(2, 9)
            }));
            setPrescriptions(prev => [...prev, ...repeated]);
        }
    };

    return {
        prescriptions,
        setPrescriptions,
        selectedDrugName,
        setSelectedDrugName,
        rxConfig,
        setRxConfig,
        localFormulary,
        setLocalFormulary,
        addPrescription,
        addDrugGroup,
        handleRepeatLastRx
    };
};

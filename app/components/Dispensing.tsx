import React, { useState, useEffect } from 'react';
import { Visit, VisitStatus, Patient, Prescription, Medication } from '../types';
import { Tablet, Pill, CheckCircle, MessageSquare, Banknote, HelpCircle } from 'lucide-react';
import { BillPrint } from './BillPrint';
import { PrintModal } from './PrintModal';

interface DispensingProps {
    visits: Visit[];
    patients: Patient[];
    drugStocks: Medication[];
    onDispense: (visitId: string, prescriptionUpdates: Prescription[]) => Promise<void>;
    selectedPatientId?: string | null;
    selectedVisitId?: string | null;
    onBackToPatients?: () => void;
}

type ToastType = 'success' | 'error' | 'info';

interface ToastMessage {
    id: string;
    message: string;
    type: ToastType;
}

export const Dispensing: React.FC<DispensingProps> = ({ visits, patients, drugStocks, onDispense, selectedPatientId = null, selectedVisitId = null, onBackToPatients }) => {
    const [encounterStatusById, setEncounterStatusById] = useState<Record<string, VisitStatus>>({});
    const [refreshedStockById, setRefreshedStockById] = useState<Record<string, number>>({});
    const toCanonicalStatus = (status: unknown): VisitStatus | null => {
        const normalized = String(status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
        if (normalized === 'pending') return VisitStatus.PENDING;
        if (normalized === 'nurse completed') return VisitStatus.NURSE_COMPLETED;
        if (normalized === 'doctor completed') return VisitStatus.DOCTOR_COMPLETED;
        if (normalized === 'dispensed' || normalized === 'finished') return VisitStatus.DISPENSED;
        if (normalized === 'locked') return VisitStatus.LOCKED;
        return null;
    };

    const pending = visits.filter(v => toCanonicalStatus(encounterStatusById[v.id] || v.status) === VisitStatus.DOCTOR_COMPLETED);
    const dispensedToday = visits.filter(v => {
        const status = toCanonicalStatus(encounterStatusById[v.id] || v.status);
        return (status === VisitStatus.DISPENSED || status === VisitStatus.LOCKED) && (v.date || '').split('T')[0] === new Date().toISOString().split('T')[0];
    });
    const [localPrescriptions, setLocalPrescriptions] = useState<Record<string, Prescription[]>>({});
    const [lastDispensed, setLastDispensed] = useState<{ visit: Visit, prescriptions: Prescription[], patient: Patient } | null>(null);
    const [patientCacheById, setPatientCacheById] = useState<Record<string, Patient>>({});
    const [printType, setPrintType] = useState<'normal' | 'thermal'>('normal');
    const [showPrintModal, setShowPrintModal] = useState(false);
    const [isDispensingByVisit, setIsDispensingByVisit] = useState<Record<string, boolean>>({});
    const [toasts, setToasts] = useState<ToastMessage[]>([]);

    const resolvePatientForVisit = (visit: Visit) => {
        return patientCacheById[visit.patientId] || patients.find(p => p.id === visit.patientId) || null;
    };

    const selectedVisit = React.useMemo(() => {
        if (selectedVisitId) {
            return visits.find((visit) => visit.id === selectedVisitId) || null;
        }
        if (!selectedPatientId) {
            return null;
        }
        const matchingVisits = visits
            .filter((visit) => visit.patientId === selectedPatientId)
            .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());
        return matchingVisits[0] || null;
    }, [visits, selectedVisitId, selectedPatientId]);

    const selectedPatient = selectedVisit ? resolvePatientForVisit(selectedVisit) : null;
    const selectedVisitStatus = toCanonicalStatus(selectedVisit?.status);
    const selectedVisitPrescriptions = selectedVisit ? (localPrescriptions[selectedVisit.id] || selectedVisit.prescriptions || []) : [];

    useEffect(() => {
        if (!patients || patients.length === 0) return;
        setPatientCacheById(prev => {
            const next = { ...prev };
            patients.forEach(p => {
                next[p.id] = p;
            });
            return next;
        });
    }, [patients]);

    const pushToast = (message: string, type: ToastType = 'info') => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== id));
        }, 4000);
    };

    // Authentication is now handled via HTTP-only cookies
    // No need to manually construct Authorization headers
    const getAuthOptions = () => ({
        credentials: 'include' as const
    });

    const parseVisitStatus = (status: unknown, appStatus: unknown): VisitStatus | null => {
        return toCanonicalStatus(appStatus) || toCanonicalStatus(status);
    };

    const refreshFromBackend = async (visitId: string) => {
        // Refresh encounter status
        const encounterRes = await fetch(`/api/fhir/Encounter/${visitId}`, {
            ...getAuthOptions()
        });
        if (encounterRes.ok) {
            const encounterData = await encounterRes.json();
            const mapped = parseVisitStatus(encounterData?.status, encounterData?.appStatus);
            if (mapped) {
                setEncounterStatusById(prev => ({ ...prev, [visitId]: mapped }));
            }
        }

        // Refresh inventory quantities
        const inventoryRes = await fetch('/api/inventory?includeInactive=true', {
            ...getAuthOptions()
        });
        if (inventoryRes.ok) {
            const inventoryData = await inventoryRes.json();
            const rows = Array.isArray(inventoryData?.data) ? inventoryData.data : [];
            if (rows.length > 0) {
                const nextStockById: Record<string, number> = {};
                rows.forEach((item: any) => {
                    const lots = Array.isArray(item?.lots) ? item.lots : [];
                    if (lots.length > 0) {
                        lots.forEach((lot: any) => {
                            const lotId = `${item.id}:${lot.batchNumber || 'UNSPECIFIED'}:${lot.expiryDate || 'na'}`;
                            const parsedQty = Number(lot?.remainingQty || 0);
                            if (Number.isFinite(parsedQty)) {
                                nextStockById[lotId] = parsedQty;
                            }
                        });
                        return;
                    }

                    const parsedQty = Number(item?.currentStock || 0);
                    if (item?.id && Number.isFinite(parsedQty)) {
                        nextStockById[item.id] = parsedQty;
                    }
                });
                setRefreshedStockById(nextStockById);
            }
        }
    };

    // Initialize local prescriptions with calculated quantities
    useEffect(() => {
        const initial: Record<string, Prescription[]> = {};
        pending.forEach(v => {
            if (!localPrescriptions[v.id]) {
                initial[v.id] = (v.prescriptions || []).map(rx => ({
                    ...rx,
                    qtyDispensed: rx.isExternalPrescription ? 0 : rx.totalQty // External prescriptions do not consume local stock.
                }));
            }
        });
        if (Object.keys(initial).length > 0) {
            setLocalPrescriptions(prev => ({ ...prev, ...initial }));
        }
    }, [pending]);

    const updateQty = (visitId: string, rxId: string, qty: number) => {
        const currentRx = localPrescriptions[visitId] || pending.find(v => v.id === visitId)?.prescriptions || [];
        const updated = currentRx.map(r => r.id === rxId ? { ...r, qtyDispensed: qty } : r);
        setLocalPrescriptions({ ...localPrescriptions, [visitId]: updated });
    };

    const calculateTotal = (visit: Visit, rxs: Prescription[]) => {
        let drugTotal = 0;
        rxs.forEach(rx => {
            if (rx.isExternalPrescription) {
                return;
            }
            const drug = drugStocks
                .filter(d => d.name === rx.medicationName && d.strength === rx.strength && d.form === rx.form)
                .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime())[0];
            if (drug) {
                drugTotal += drug.sellingPrice * (rx.qtyDispensed || 0);
            }
        });
        return drugTotal + (visit.doctorCharge || 0);
    };

    const getStockQuantity = (drug: Medication) => {
        const refreshedQty = refreshedStockById[drug.id];
        return typeof refreshedQty === 'number' ? refreshedQty : drug.stockQuantity;
    };

    const openPrintForVisit = async (visit: Visit) => {
        let patient = resolvePatientForVisit(visit);
        if (!patient) {
            try {
                const response = await fetch(`/api/fhir/Patient/${encodeURIComponent(visit.patientId)}`, {
                    credentials: 'include'
                });
                if (response.ok) {
                    const fetched = await response.json();
                    if (fetched && fetched.id) {
                        patient = fetched as Patient;
                        setPatientCacheById(prev => ({ ...prev, [patient!.id]: patient! }));
                    }
                }
            } catch (error) {
                console.error('Failed to fetch patient for receipt reprint:', error);
            }
        }

        if (!patient) {
            pushToast('Could not load patient details for printing.', 'error');
            return;
        }

        const sourceRxs = (localPrescriptions[visit.id] || visit.prescriptions || []).map(rx => ({
            ...rx,
            qtyDispensed: rx.isExternalPrescription ? 0 : (rx.qtyDispensed || rx.totalQty),
        }));

        if (sourceRxs.length === 0) {
            pushToast('No dispensed prescriptions found to print.', 'error');
            return;
        }

        setLastDispensed({ visit, prescriptions: sourceRxs, patient });
        setShowPrintModal(true);
    };

    return (
        <div className="relative">
            <div className="space-y-8 animate-in slide-in-from-bottom-5 duration-500 no-print">
                <div>
                    <h2 className="flex items-center gap-3 text-2xl font-black tracking-tight text-slate-800">
                        <Pill size={32} className="text-teal-600"/> Clinical Pharmacy Unit
                    </h2>
                    <p className="text-slate-500 font-medium mt-1">Dispense ordered treatment courses and collect payments.</p>
                </div>

                {selectedVisit && selectedPatient && selectedVisitPrescriptions.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-[32px] p-6 shadow-sm space-y-4">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <div className="text-xs font-semibold text-teal-700">Selected Prescription</div>
                                <h3 className="text-xl font-black text-slate-900 mt-1">{selectedPatient.fullName}</h3>
                                <p className="text-sm font-medium text-slate-500">
                                    {selectedVisit.status} • {new Date(selectedVisit.date).toLocaleString()}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                {selectedVisitStatus && (selectedVisitStatus === VisitStatus.DISPENSED || selectedVisitStatus === VisitStatus.LOCKED) ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            void openPrintForVisit(selectedVisit);
                                        }}
                                        className="btn-secondary bg-slate-900 text-white hover:bg-black hover:text-white"
                                    >
                                        Print Receipt
                                    </button>
                                ) : null}
                                {onBackToPatients ? (
                                    <button
                                        type="button"
                                        onClick={onBackToPatients}
                                        className="btn-secondary"
                                    >
                                        Back to Patients
                                    </button>
                                ) : null}
                            </div>
                        </div>

                        <div className="space-y-3">
                            {selectedVisitPrescriptions.map((rx) => (
                                <div key={`selected-${selectedVisit.id}-${rx.id}`} className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
                                    <div className="text-sm font-black text-slate-900">
                                        {rx.medicationName} {rx.strength}
                                    </div>
                                    <div className="mt-1 text-sm font-medium text-slate-500">
                                        {rx.dosage} • {rx.frequency} • {rx.duration}
                                    </div>
                                    <div className="mt-2 text-sm font-medium text-slate-600">
                                        {rx.isExternalPrescription
                                            ? 'External prescription'
                                            : `Required: ${rx.totalQty} • Issued: ${rx.qtyDispensed || 0}`}
                                    </div>
                                    {rx.instructions ? (
                                        <div className="mt-1 text-sm text-slate-500">{rx.instructions}</div>
                                    ) : null}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                    {pending.length === 0 ? (
                        <div className="col-span-full py-20 bg-white border-2 border-dashed rounded-3xl text-slate-300 italic flex flex-col items-center justify-center gap-4">
                            <Pill size={48} className="opacity-20"/> No pending prescriptions.
                        </div>
                    ) : (
                        pending.map(v => {
                            const pat = resolvePatientForVisit(v);
                            const rxs = localPrescriptions[v.id] || v.prescriptions || [];
                            const totalAmount = calculateTotal(v, rxs);

                            return (
                                <div key={v.id} className="bg-white border border-slate-200 rounded-[40px] p-8 shadow-xl flex flex-col justify-between hover:shadow-2xl transition-all border-l-8 border-l-teal-600">
                                    <div>
                                        <div className="flex justify-between items-start mb-6 border-b border-slate-50 pb-4">
                                            <div className="flex flex-col">
                                                <h3 className="text-xl font-black tracking-tight text-slate-800">{pat?.fullName}</h3>
                                                <p className="text-xs font-semibold text-slate-500">Patient Ref: {pat?.patientNumber || v.patientId}</p>
                                            </div>
                                            <div className="text-right">
                                                <div className="mb-1 text-xs font-semibold text-slate-500">Total to Collect</div>
                                                <div className="text-2xl font-black text-teal-600">LKR {totalAmount.toLocaleString()}</div>
                                            </div>
                                        </div>

                                        {v.noteForNurse && (
                                            <div className="bg-amber-50 border border-amber-100 p-4 rounded-2xl mb-6 flex gap-3 items-start">
                                                <MessageSquare size={18} className="text-amber-600 shrink-0 mt-0.5"/>
                                                <div>
                                                    <span className="mb-1 block text-xs font-semibold text-amber-800">Doctor's Note for Dispenser</span>
                                                    <p className="text-xs font-bold text-amber-900 leading-relaxed">{v.noteForNurse}</p>
                                                </div>
                                            </div>
                                        )}

                                        <div className="space-y-4 mb-8">
                                            {rxs.map(rx => {
                                                const drug = drugStocks
                                                    .filter(d => d.name === rx.medicationName && d.strength === rx.strength && d.form === rx.form)
                                                    .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime())[0];
                                                return (
                                                    <div key={rx.id} className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50/50 p-5 rounded-3xl border border-slate-100">
                                                        <div className="flex-1">
                                                            <div className="font-black text-slate-800 flex items-center gap-2">
                                                                <Tablet size={16} className="text-teal-600"/>
                                                                {rx.medicationName} {rx.strength}
                                                                {drug?.brand && <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-500">Brand: {drug.brand}</span>}
                                                                {rx.isExternalPrescription && (
                                                                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-700">
                                                                        External
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="mt-1 text-sm font-semibold text-slate-500">{rx.dosage} - {rx.frequency} for {rx.duration}</div>
                                                            <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-teal-700">
                                                                <HelpCircle size={10}/> {rx.isExternalPrescription ? 'External supply, not billed from local stock.' : `Calculated Required: ${rx.totalQty} Units`}
                                                            </div>
                                                        </div>
                                                        <div className="w-full md:w-32">
                                                            <label className="mb-1 block text-xs font-semibold text-slate-500">Qty to Issue</label>
                                                            <input 
                                                                type="number" 
                                                                min="0"
                                                                className="field-input p-3 text-sm font-semibold" 
                                                                placeholder={rx.isExternalPrescription ? 'External' : 'Qty'} 
                                                                value={rx.isExternalPrescription ? 0 : (rx.qtyDispensed || '')}
                                                                disabled={rx.isExternalPrescription}
                                                                onChange={e => updateQty(v.id, rx.id, parseInt(e.target.value) || 0)}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="bg-slate-50 p-6 rounded-3xl mb-8 space-y-3">
                                            <div className="flex justify-between text-sm font-semibold text-slate-500">
                                                <span>Doctor's Consultation</span>
                                                <span className="text-slate-800">LKR {v.doctorCharge?.toLocaleString()}</span>
                                            </div>
                                            <div className="flex justify-between text-sm font-semibold text-slate-500">
                                                <span>Medication Total</span>
                                                <span className="text-slate-800">LKR {(totalAmount - (v.doctorCharge || 0)).toLocaleString()}</span>
                                            </div>
                                            <div className="h-px bg-slate-200 my-2"></div>
                                            <div className="flex justify-between text-base font-bold text-slate-800">
                                                <span>Grand Total</span>
                                                <span className="text-teal-600">LKR {totalAmount.toLocaleString()}</span>
                                            </div>
                                        </div>
                                    </div>
                                    <button 
                                        disabled={!!isDispensingByVisit[v.id]}
                                        onClick={async () => {
                                            // Validate quantities before dispensing
                                            const allQtiesEntered = rxs.every(rx => rx.isExternalPrescription || ((rx.qtyDispensed || 0) > 0));
                                            if (!allQtiesEntered) {
                                                pushToast('Please enter valid quantities for all medications before dispensing.', 'error');
                                                return;
                                            }

                                            setIsDispensingByVisit(prev => ({ ...prev, [v.id]: true }));
                                            const updatedRxs = rxs.map(rx => {
                                                const drug = drugStocks
                                                    .filter(d => d.name === rx.medicationName && d.strength === rx.strength && d.form === rx.form)
                                                    .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime())[0];
                                                if (rx.isExternalPrescription) {
                                                    return {
                                                        ...rx,
                                                        qtyDispensed: 0,
                                                        dispensedPrice: 0,
                                                        dispensedCost: 0,
                                                    };
                                                }
                                                return {
                                                    ...rx,
                                                    dispensedPrice: drug?.sellingPrice || 0,
                                                    dispensedCost: drug?.purchasePrice || 0
                                                };
                                            });
                                            try {
                                                await onDispense(v.id, updatedRxs);
                                                await refreshFromBackend(v.id);
                                                pushToast('Medication dispensed successfully.', 'success');
                                                if (pat) {
                                                    setLastDispensed({ visit: v, prescriptions: updatedRxs, patient: pat });
                                                }
                                                setShowPrintModal(true);
                                            } catch (error) {
                                                const message = error instanceof Error ? error.message : 'Dispensing failed.';
                                                if (message.toLowerCase().includes('conflict') || message.includes('409')) {
                                                    pushToast(`Stock conflict: ${message}`, 'error');
                                                } else {
                                                    pushToast(`Dispense failed: ${message}`, 'error');
                                                }
                                                console.error('Dispense UI error:', error);
                                            } finally {
                                                setIsDispensingByVisit(prev => ({ ...prev, [v.id]: false }));
                                            }
                                        }} 
                                        className="btn-primary w-full justify-center rounded-3xl py-5 text-base font-bold shadow-xl hover:bg-black disabled:hover:scale-100"
                                    >
                                        <CheckCircle size={24} className="text-teal-400"/> {isDispensingByVisit[v.id] ? 'Dispensing...' : 'Dispense & Collect'}
                                    </button>
                                </div>
                            );
                        })
                    )}
                </div>

                {dispensedToday.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-semibold text-slate-500">Dispensed Today</h3>
                            <span className="text-xs font-medium text-slate-400">Reprint receipts</span>
                        </div>
                        <div className="space-y-3">
                            {dispensedToday.map(v => {
                                const pat = resolvePatientForVisit(v);
                                return (
                                    <div key={`dispensed-${v.id}`} className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-slate-100 bg-slate-50">
                                        <div>
                                            <p className="text-sm font-bold text-slate-800">{pat?.fullName || v.patientId}</p>
                                            <p className="text-xs font-medium text-slate-500">{v.status} • {new Date(v.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void openPrintForVisit(v);
                                            }}
                                            className="btn-secondary bg-slate-900 text-white hover:bg-black hover:text-white"
                                        >
                                            Print Receipt
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {/* Toast notifications */}
            <div className="fixed top-6 right-6 z-[9999] space-y-3 w-[min(92vw,360px)] no-print">
                {toasts.map(toast => (
                    <div
                        key={toast.id}
                        className={`rounded-2xl px-4 py-3 shadow-xl border text-sm font-semibold animate-in fade-in slide-in-from-top-2 ${
                            toast.type === 'success'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : toast.type === 'error'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-sky-50 text-sky-800 border-sky-200'
                        }`}
                    >
                        {toast.message}
                    </div>
                ))}
            </div>

            {/* Print Modal */}
            {showPrintModal && lastDispensed && (
                <PrintModal 
                    visit={lastDispensed.visit}
                    patient={lastDispensed.patient}
                    prescriptions={lastDispensed.prescriptions}
                    drugStocks={drugStocks.map(d => ({ ...d, stockQuantity: getStockQuantity(d) }))}
                    printType={printType}
                    setPrintType={setPrintType}
                    onClose={() => setShowPrintModal(false)}
                    calculateTotal={calculateTotal}
                />
            )}

            {/* Print-only content */}
            {lastDispensed && (
                <div className="print-only">
                    <BillPrint 
                        visit={lastDispensed.visit} 
                        patient={lastDispensed.patient} 
                        prescriptions={lastDispensed.prescriptions} 
                        drugStocks={drugStocks.map(d => ({ ...d, stockQuantity: getStockQuantity(d) }))} 
                        type={printType} 
                    />
                </div>
            )}
        </div>
    );
};

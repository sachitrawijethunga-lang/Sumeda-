
import React from 'react';
import { X, FileText, Smartphone, Printer } from 'lucide-react';
import { Visit, Patient, Prescription, Medication } from '../types';
import { BillPrint } from './BillPrint';

interface PrintModalProps {
    visit: Visit;
    patient: Patient;
    prescriptions: Prescription[];
    drugStocks: Medication[];
    printType: 'normal' | 'thermal';
    setPrintType: (type: 'normal' | 'thermal') => void;
    onClose: () => void;
    calculateTotal: (visit: Visit, rxs: Prescription[]) => number;
}

export const PrintModal: React.FC<PrintModalProps> = ({
    visit,
    patient,
    prescriptions,
    drugStocks,
    printType,
    setPrintType,
    onClose,
    calculateTotal
}) => {
    return (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 no-print">
            <div className="bg-white rounded-[40px] w-full max-w-4xl max-h-[90vh] shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden flex flex-col">
                <div className="p-8 border-b border-slate-50 flex items-center justify-between bg-teal-600 text-white">
                    <div>
                        <h3 className="text-2xl font-black">Payment Confirmed</h3>
                        <p className="text-teal-100 text-sm font-medium">The bill has been finalized. You can now print the receipt.</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-xl transition-all">
                        <X size={24} />
                    </button>
                </div>
                
                <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                        <div className="lg:col-span-1 space-y-6">
                            <div className="space-y-4">
                                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Printer Type</h4>
                                <div className="grid grid-cols-1 gap-3">
                                    <button 
                                        onClick={() => setPrintType('normal')}
                                        className={`p-6 rounded-3xl border-2 transition-all flex items-center gap-4 ${printType === 'normal' ? 'border-teal-600 bg-teal-50 text-teal-900 shadow-lg' : 'border-white bg-white text-slate-400 hover:border-slate-200'}`}
                                    >
                                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${printType === 'normal' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                                            <FileText size={24} />
                                        </div>
                                        <div className="text-left">
                                            <div className="font-black uppercase tracking-tight text-sm">Normal Printer</div>
                                            <div className="text-[10px] font-bold opacity-60">A4 / A5 Standard</div>
                                        </div>
                                    </button>
                                    <button 
                                        onClick={() => setPrintType('thermal')}
                                        className={`p-6 rounded-3xl border-2 transition-all flex items-center gap-4 ${printType === 'thermal' ? 'border-teal-600 bg-teal-50 text-teal-900 shadow-lg' : 'border-white bg-white text-slate-400 hover:border-slate-200'}`}
                                    >
                                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${printType === 'thermal' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                                            <Smartphone size={24} />
                                        </div>
                                        <div className="text-left">
                                            <div className="font-black uppercase tracking-tight text-sm">Thermal Printer</div>
                                            <div className="text-[10px] font-bold opacity-60">80mm POS Receipt</div>
                                        </div>
                                    </button>
                                </div>
                            </div>

                            <div className="bg-white p-6 rounded-[32px] border border-slate-200 shadow-sm">
                                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4">Quick Summary</h4>
                                <div className="space-y-3">
                                    <div className="flex justify-between text-xs font-bold text-slate-500">
                                        <span>Patient</span>
                                        <span className="text-slate-800">{patient.fullName}</span>
                                    </div>
                                    <div className="flex justify-between text-xs font-bold text-slate-500">
                                        <span>Total Amount</span>
                                        <span className="text-teal-600 font-black">LKR {calculateTotal(visit, prescriptions).toLocaleString()}</span>
                                    </div>
                                </div>
                            </div>

                            <button 
                                onClick={() => window.print()}
                                className="w-full bg-slate-900 text-white py-5 rounded-3xl font-black shadow-xl hover:bg-black flex items-center justify-center gap-3 transition-all active:scale-95"
                            >
                                <Printer size={24} className="text-teal-400"/> Print Receipt
                            </button>
                        </div>
                        
                        <div className="lg:col-span-2">
                            <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2 mb-4">Preview</h4>
                            <div className="bg-slate-200 p-8 rounded-[40px] shadow-inner overflow-x-auto">
                                <div className="min-w-fit">
                                    <BillPrint 
                                        visit={visit} 
                                        patient={patient} 
                                        prescriptions={prescriptions} 
                                        drugStocks={drugStocks} 
                                        type={printType} 
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

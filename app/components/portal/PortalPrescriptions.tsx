
import React from 'react';
import { Prescription } from '../../types';
import { Pill, AlertCircle, Clock } from 'lucide-react';

interface PortalPrescriptionsProps {
    activePrescriptions: Prescription[];
}

export const PortalPrescriptions: React.FC<PortalPrescriptionsProps> = ({ activePrescriptions }) => {
    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Active Prescriptions</h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {activePrescriptions.length > 0 ? (
                    activePrescriptions.map((rx, idx) => (
                        <div key={idx} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden group">
                            <div className="absolute top-0 right-0 w-24 h-24 bg-teal-50 rounded-full -mr-12 -mt-12 transition-transform group-hover:scale-110" />
                            <div className="flex items-start gap-5 relative">
                                <div className="w-12 h-12 bg-teal-50 rounded-xl flex items-center justify-center text-[#0f766e] shrink-0">
                                    <Pill size={24} />
                                </div>
                                <div className="flex-1">
                                    <div className="text-lg font-bold text-slate-900 mb-1">{rx.medicationName}</div>
                                    <div className="text-sm font-medium text-slate-500 mb-4">{rx.strength} • {rx.form}</div>
                                    
                                    <div className="space-y-3">
                                        <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl">
                                            <Clock size={16} className="text-slate-400" />
                                            <div>
                                                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Dosage</div>
                                                <div className="text-sm font-medium text-slate-900">{rx.dosage} • {rx.frequency}</div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl">
                                            <AlertCircle size={16} className="text-slate-400" />
                                            <div>
                                                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Instructions</div>
                                                <div className="text-sm font-medium text-slate-900">{rx.instructions}</div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))
                ) : (
                    <div className="col-span-full bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-16 text-center">
                        <Pill className="mx-auto text-slate-400 mb-4" size={48} />
                        <p className="text-slate-500 font-medium">No active prescriptions.</p>
                    </div>
                )}
            </div>
        </div>
    );
};

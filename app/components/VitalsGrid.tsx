
import React from 'react';
import { Vitals } from '../types';
import { HeartPulse, Activity, Droplets, Thermometer } from 'lucide-react';

interface VitalsGridProps {
    vitals?: Vitals;
    onEdit?: () => void;
}

export const VitalsGrid: React.FC<VitalsGridProps> = ({ vitals, onEdit }) => {
    return (
        <div className="mb-6 grid grid-cols-2 md:grid-cols-5 gap-4 no-print animate-in slide-in-from-top-2 duration-500 relative">
            {onEdit && (
                <button 
                    onClick={onEdit}
                    className="absolute -top-3 -right-3 z-10 bg-white shadow-md border border-teal-200 p-2 rounded-full text-teal-600 hover:bg-teal-50 transition-all"
                    title="Edit Vitals"
                >
                    <HeartPulse size={18} />
                </button>
            )}
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#3b8b88] text-white flex items-center justify-center shrink-0">
                    <HeartPulse size={24} />
                </div>
                <div>
                    <div className="text-xs text-slate-500 font-medium mb-0.5">Blood Pressure</div>
                    <div className={`text-lg font-bold ${(vitals?.systolicBP || 0) >= 140 ? 'text-rose-600' : 'text-slate-900'}`}>
                        {vitals?.systolicBP || '--'}/{vitals?.diastolicBP || '--'} <span className="text-xs text-slate-500 font-medium">mmHg</span>
                    </div>
                </div>
            </div>
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#2563eb] text-white flex items-center justify-center shrink-0 font-bold text-sm">
                    BMI
                </div>
                <div>
                    <div className="text-xs text-slate-500 font-medium mb-0.5">BMI</div>
                    <div className={`text-lg font-bold ${(vitals?.bmi || 0) >= 25 ? 'text-amber-600' : 'text-slate-900'}`}>
                        {vitals?.bmi || '--'} <span className="text-xs text-slate-500 font-medium">kg/m²</span>
                    </div>
                </div>
            </div>
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#0d9488] text-white flex items-center justify-center shrink-0">
                    <Activity size={24} />
                </div>
                <div>
                    <div className="text-xs text-slate-500 font-medium mb-0.5">Pulse Rate</div>
                    <div className="text-lg font-bold text-slate-900">
                        {vitals?.heartRate || '--'} <span className="text-xs text-slate-500 font-medium">bpm</span>
                    </div>
                </div>
            </div>
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#2563eb] text-white flex items-center justify-center shrink-0">
                    <Droplets size={24} />
                </div>
                <div>
                    <div className="text-xs text-slate-500 font-medium mb-0.5">SpO2 Level</div>
                    <div className={`text-lg font-bold ${(vitals?.spo2 || 100) < 95 ? 'text-rose-600' : 'text-slate-900'}`}>
                        {vitals?.spo2 || '--'}<span className="text-xs text-slate-500 font-medium">%</span>
                    </div>
                </div>
            </div>
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#3b8b88] text-white flex items-center justify-center shrink-0">
                    <Thermometer size={24} />
                </div>
                <div>
                    <div className="text-xs text-slate-500 font-medium mb-0.5">Temperature</div>
                    <div className="text-lg font-bold text-slate-900">
                        {vitals?.temp || '--'}<span className="text-xs text-slate-500 font-medium">°C</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

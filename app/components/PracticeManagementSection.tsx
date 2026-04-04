
import React from 'react';
import { Clock, X } from 'lucide-react';

interface PracticeManagementSectionProps {
    doctorSummary: string;
    setDoctorSummary: (val: string) => void;
    nextReviewDate: string;
    setNextReviewDate: (val: string) => void;
}

export const PracticeManagementSection: React.FC<PracticeManagementSectionProps> = ({
    doctorSummary,
    setDoctorSummary,
    nextReviewDate,
    setNextReviewDate
}) => {
    return (
        <div className="space-y-3">
            <div className="flex justify-between items-center">
                <div className="flex items-center gap-3">
                    <h3 className="font-black text-slate-400 uppercase text-[10px] tracking-widest ml-1">Practice Management Summary</h3>
                    <button 
                        onClick={() => setDoctorSummary('Stable, follow up as planned.')}
                        className="text-[9px] font-black text-teal-600 uppercase hover:underline"
                    >
                        Normal
                    </button>
                </div>
                <div className="flex items-center gap-2">
                    <Clock size={14} className="text-slate-400" />
                    <span className="text-[10px] font-black text-slate-400 uppercase">Next Review</span>
                </div>
            </div>
            <textarea 
                className="w-full border border-slate-200 rounded-3xl p-6 h-32 text-sm outline-none shadow-inner bg-slate-50/10 focus:ring-4 focus:ring-teal-50 transition-all" 
                placeholder="Follow-up plan..." 
                value={doctorSummary} 
                onChange={e => setDoctorSummary(e.target.value)} 
            />
            
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex justify-between items-center">
                    <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest">Plan Next Review Date</label>
                    {nextReviewDate && (
                        <span className="text-[10px] font-black text-teal-600 bg-teal-50 px-2 py-0.5 rounded-lg border border-teal-100">
                            {new Date(nextReviewDate).toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}
                        </span>
                    )}
                </div>
                
                <div className="flex flex-wrap gap-2">
                                    {[
                                        { label: '3 Days', value: 3, unit: 'days' },
                                        { label: '1 Week', value: 7, unit: 'days' },
                                        { label: '2 Weeks', value: 14, unit: 'days' },
                                        { label: '1 Month', value: 1, unit: 'months' },
                                        { label: '3 Months', value: 3, unit: 'months' },
                                        { label: '6 Months', value: 6, unit: 'months' },
                                    ].map((opt) => {
                                        const targetDate = new Date();
                                        if (opt.unit === 'days') targetDate.setDate(targetDate.getDate() + opt.value);
                                        else targetDate.setMonth(targetDate.getMonth() + opt.value);
                                        const dateStr = targetDate.toISOString().split('T')[0];
                                        const isActive = nextReviewDate === dateStr;
                                        
                                        return (
                                            <button
                                                key={opt.label}
                                                onClick={() => setNextReviewDate(dateStr)}
                                                className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border ${
                                                    isActive 
                                                    ? 'bg-teal-600 text-white border-teal-600 shadow-md scale-[1.05]' 
                                                    : 'bg-white text-slate-500 border-slate-200 hover:border-teal-300 hover:text-teal-600'
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        );
                                    })}
                </div>

                <div className="flex items-center gap-3 pt-2">
                    <input 
                        type="date" 
                        className="flex-1 bg-white border border-slate-200 rounded-xl p-2 text-[11px] font-black outline-none focus:ring-2 focus:ring-teal-200"
                        value={nextReviewDate}
                        onChange={e => setNextReviewDate(e.target.value)}
                    />
                    {nextReviewDate && (
                        <button 
                            onClick={() => setNextReviewDate('')}
                            className="p-2 text-slate-400 hover:text-red-500 transition-all"
                            title="Clear Date"
                        >
                            <X size={18} />
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

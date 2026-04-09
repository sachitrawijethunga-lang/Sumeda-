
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
                    <h3 className="ml-1 text-base font-black tracking-tight text-slate-700">Practice Management Summary</h3>
                    <button 
                        type="button"
                        onClick={() => setDoctorSummary('Stable, follow up as planned.')}
                        className="btn-ghost px-2 py-2 text-teal-600 hover:bg-teal-50"
                    >
                        Normal
                    </button>
                </div>
                <div className="flex items-center gap-2">
                    <Clock size={14} className="text-slate-400" />
                    <span className="text-sm font-medium text-slate-400">Next review</span>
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
                    <label className="field-label">Plan next review date</label>
                    {nextReviewDate && (
                        <span className="badge-info">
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
                                                type="button"
                                                onClick={() => setNextReviewDate(dateStr)}
                                                className={`rounded-xl border px-3 py-1.5 text-sm font-semibold transition-all ${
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
                        className="field-input flex-1 bg-white p-2 text-sm font-semibold"
                        value={nextReviewDate}
                        onChange={e => setNextReviewDate(e.target.value)}
                    />
                    {nextReviewDate && (
                        <button 
                            type="button"
                            onClick={() => setNextReviewDate('')}
                            className="btn-ghost px-2 py-2 text-slate-400 hover:bg-red-50 hover:text-red-500"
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

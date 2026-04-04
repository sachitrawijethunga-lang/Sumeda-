
import React from 'react';
import { FlaskConical } from 'lucide-react';
import { InvestigationResult } from '../types';

interface LabResultsReviewProps {
    results: InvestigationResult[];
}

export const LabResultsReview: React.FC<LabResultsReviewProps> = ({ results }) => {
    if (!results || results.length === 0) return null;

    const groupedResults = results.reduce((acc: Record<string, InvestigationResult[]>, res) => {
        const group = res.groupName || 'General';
        if (!acc[group]) acc[group] = [];
        acc[group].push(res);
        return acc;
    }, {});

    return (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-6">
                <h3 className="font-semibold text-slate-800 flex items-center gap-2 text-sm">
                    <FlaskConical size={18} className="text-slate-500" /> Current Visit Diagnostics
                </h3>
                <span className="text-xs font-medium text-slate-500">
                    {results.length} Tests Reported
                </span>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {Object.entries(groupedResults).map(([group, groupResults]: [string, InvestigationResult[]]) => (
                    <div key={group} className="bg-slate-50 border border-slate-200 rounded-xl p-4 shadow-sm">
                        <div className="text-xs font-semibold text-slate-600 mb-3 pb-2 border-b border-slate-200">{group}</div>
                        <div className="space-y-3">
                            {groupResults.map((res, i) => (
                                <div key={i} className="flex justify-between items-center">
                                    <div className="text-sm font-medium text-slate-700">{res.testName}</div>
                                    <div className="flex items-baseline gap-1">
                                        <span className={`text-base font-bold ${res.testName.toLowerCase().includes('sugar') && parseFloat(res.value || '0') >= 180 ? 'text-rose-600' : 'text-slate-900'}`}>{res.value}</span>
                                        <span className="text-xs text-slate-500 font-medium">{res.unit}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

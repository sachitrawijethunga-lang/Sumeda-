import React from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts';
import { Visit } from '../types';
import { Activity } from 'lucide-react';

interface TrendAnalysisProps {
    visits: Visit[];
}

export const TrendAnalysis: React.FC<TrendAnalysisProps> = ({ visits }) => {
    // Sort visits by date ascending
    const sortedVisits = [...(visits || [])].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const data = sortedVisits.map(v => ({
        dateLabel: new Date(v.date).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
        systolic: v.vitals?.systolicBP,
        diastolic: v.vitals?.diastolicBP,
        bmi: v.vitals?.bmi,
        weight: v.vitals?.weight
    }));

    return (
        <div className="no-print">
            <h3 className="font-semibold text-slate-800 mb-6 flex items-center gap-2 text-sm">
                <Activity size={18} className="text-slate-500" /> Vitals Trend Analysis
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 shadow-sm">
                    <h4 className="text-xs font-semibold text-slate-600 mb-4">Blood Pressure Trend</h4>
                    <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={data} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                                <XAxis dataKey="dateLabel" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                <YAxis domain={[60, 180]} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                <Tooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                                <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
                                <ReferenceLine y={140} label={{ position: 'insideTopLeft', value: 'Max Sys', fill: '#ef4444', fontSize: 10 }} stroke="#ef4444" strokeDasharray="3 3" />
                                <Line type="monotone" dataKey="systolic" stroke="#ef4444" strokeWidth={2} name="Systolic" dot={{ r: 3, strokeWidth: 2 }} activeDot={{ r: 5 }} />
                                <Line type="monotone" dataKey="diastolic" stroke="#3b82f6" strokeWidth={2} name="Diastolic" dot={{ r: 3, strokeWidth: 2 }} activeDot={{ r: 5 }} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 shadow-sm">
                    <h4 className="text-xs font-semibold text-slate-600 mb-4">Metabolic Trend (BMI & Weight)</h4>
                    <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={data} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                                <XAxis dataKey="dateLabel" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                <YAxis yAxisId="left" orientation="left" stroke="#8b5cf6" domain={[15, 35]} tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                                <YAxis yAxisId="right" orientation="right" stroke="#10b981" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                                <Tooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                                <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
                                <Line yAxisId="left" type="monotone" dataKey="bmi" stroke="#8b5cf6" name="BMI" strokeWidth={2} dot={{ r: 3, strokeWidth: 2 }} activeDot={{ r: 5 }} />
                                <Line yAxisId="right" type="monotone" dataKey="weight" stroke="#10b981" name="Weight (kg)" strokeWidth={2} dot={{ r: 3, strokeWidth: 2 }} activeDot={{ r: 5 }} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
};
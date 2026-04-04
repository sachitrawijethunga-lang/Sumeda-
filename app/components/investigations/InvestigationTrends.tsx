
import React from 'react';
import { TrendingUp, Activity } from 'lucide-react';
import { 
    LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, 
    Legend, ResponsiveContainer 
} from 'recharts';

interface InvestigationTrendsProps {
    uniqueTests: string[];
    selectedTest: string | null;
    onSelectTest: (test: string) => void;
    trendData: any[];
    allInvestigationsCount: number;
    abnormalCount: number;
    lastUpdated: string;
}

export const InvestigationTrends: React.FC<InvestigationTrendsProps> = ({
    uniqueTests,
    selectedTest,
    onSelectTest,
    trendData,
    allInvestigationsCount,
    abnormalCount,
    lastUpdated
}) => {
    return (
        <div className="space-y-6">
            <div className="bg-white p-8 rounded-[40px] border border-slate-100 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10">
                    <div>
                        <h3 className="text-lg font-black text-slate-800 tracking-tight flex items-center gap-2">
                            <TrendingUp className="text-teal-600" /> Longitudinal Trend Analysis
                        </h3>
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Visualize patient progress over time</p>
                    </div>
                    <div className="w-full md:w-72">
                        <label className="block text-[10px] font-black text-slate-400 uppercase mb-2 tracking-widest">Select Parameter</label>
                        <select 
                            className="w-full bg-slate-50 border-none rounded-2xl px-4 py-3 text-sm font-bold focus:ring-2 focus:ring-teal-500/20 transition-all outline-none"
                            value={selectedTest || ''}
                            onChange={e => onSelectTest(e.target.value)}
                        >
                            <option value="">Choose a test...</option>
                            {uniqueTests.map(test => (
                                <option key={test} value={test}>{test}</option>
                            ))}
                        </select>
                    </div>
                </div>

                {selectedTest ? (
                    <div className="h-[400px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={trendData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis 
                                    dataKey="date" 
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fontSize: 10, fontWeight: 700, fill: '#94a3b8' }}
                                    dy={10}
                                />
                                <YAxis 
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fontSize: 10, fontWeight: 700, fill: '#94a3b8' }}
                                    dx={-10}
                                />
                                <Tooltip 
                                    contentStyle={{ 
                                        borderRadius: '16px', 
                                        border: 'none', 
                                        boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                                        padding: '12px'
                                    }}
                                    labelStyle={{ fontWeight: 900, fontSize: '12px', color: '#1e293b', marginBottom: '4px' }}
                                />
                                <Legend verticalAlign="top" align="right" iconType="circle" />
                                <Line 
                                    type="monotone" 
                                    dataKey="value" 
                                    name={selectedTest}
                                    stroke="#0d9488" 
                                    strokeWidth={4}
                                    dot={{ r: 6, fill: '#0d9488', strokeWidth: 2, stroke: '#fff' }}
                                    activeDot={{ r: 8, strokeWidth: 0 }}
                                />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                ) : (
                    <div className="py-32 text-center bg-slate-50 rounded-[32px] border-2 border-dashed border-slate-100">
                        <div className="flex flex-col items-center gap-4 text-slate-300">
                            <Activity size={48} className="opacity-20" />
                            <p className="text-sm font-bold italic">Select a parameter to view its longitudinal trend.</p>
                        </div>
                    </div>
                )}
            </div>

            {/* Quick Stats Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Total Tests</div>
                    <div className="text-3xl font-black text-slate-800">{allInvestigationsCount}</div>
                </div>
                <div className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Abnormal Flags</div>
                    <div className="text-3xl font-black text-red-600">{abnormalCount}</div>
                </div>
                <div className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Last Updated</div>
                    <div className="text-xl font-black text-slate-800">{lastUpdated}</div>
                </div>
            </div>
        </div>
    );
};

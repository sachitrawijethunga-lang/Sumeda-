
import React from 'react';
import { Patient, Visit, Appointment, AppointmentStatus } from '../../types';
import { 
    Heart, 
    Calendar, 
    Clock, 
    Activity, 
    TrendingUp,
    ChevronRight,
    Bell,
    Plus,
    AlertCircle
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

interface PortalDashboardProps {
    patient: Patient;
    visits: Visit[];
    appointments: Appointment[];
    vitalsData: any[];
    nextReview?: string;
    setActiveView: (view: any) => void;
    setShowAptModal: (show: boolean) => void;
}

export const PortalDashboard: React.FC<PortalDashboardProps> = ({ 
    patient, 
    visits, 
    appointments, 
    vitalsData, 
    nextReview, 
    setActiveView,
    setShowAptModal
}) => {
    const upcomingApt = appointments.find(a =>
        a.status === AppointmentStatus.CONFIRMED ||
        a.status === AppointmentStatus.PENDING ||
        a.status === AppointmentStatus.ARRIVED
    );

    return (
        <div className="space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-700">
            <header className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Welcome back, <span className="text-[#3b8b88]">{patient.fullName?.split(' ')[0] || 'Patient'}</span></h1>
                    <p className="text-slate-500 font-medium text-sm mt-1">Your health overview for today</p>
                </div>
                <div className="flex items-center gap-3">
                    <button className="w-10 h-10 bg-white rounded-xl border border-slate-200 flex items-center justify-center text-slate-400 hover:text-[#3b8b88] transition-all shadow-sm">
                        <Bell size={18} />
                    </button>
                    <button 
                        onClick={() => setShowAptModal(true)}
                        className="bg-[#0f766e] text-white px-6 py-3 rounded-xl font-semibold text-sm flex items-center gap-2 shadow-sm hover:bg-teal-800 transition-all"
                    >
                        <Plus size={18} />
                        Request Appointment
                    </button>
                </div>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Stats Cards */}
                <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden group">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-teal-50 rounded-full -mr-12 -mt-12 transition-transform group-hover:scale-110" />
                        <Activity className="text-[#3b8b88] mb-4 relative" size={28} />
                        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1 relative">Last Vitals</h3>
                        <div className="flex items-baseline gap-2 relative">
                            <span className="text-2xl font-bold text-slate-900">{vitalsData[vitalsData.length-1]?.systolic || '--'}/{vitalsData[vitalsData.length-1]?.diastolic || '--'}</span>
                            <span className="text-[10px] font-bold text-slate-400 uppercase">mmHg</span>
                        </div>
                        <div className="mt-4 flex items-center gap-2 text-[10px] font-bold text-emerald-600 uppercase tracking-widest relative">
                            <TrendingUp size={12} />
                            Stable Trend
                        </div>
                    </div>

                    <div className="bg-[#102a3a] p-6 rounded-2xl shadow-sm relative overflow-hidden group">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-white/5 rounded-full -mr-12 -mt-12" />
                        <Calendar className="text-[#3b8b88] mb-4 relative" size={28} />
                        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1 relative">Next Review</h3>
                        <div className="text-2xl font-bold text-white relative">
                            {nextReview ? new Date(nextReview).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'None Scheduled'}
                        </div>
                        <div className="mt-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest relative">
                            {nextReview ? 'Follow-up consultation' : 'No upcoming reviews'}
                        </div>
                    </div>
                </div>

                {/* Upcoming Appointment Card */}
                <div className="bg-[#0f766e] p-6 rounded-2xl text-white shadow-sm relative overflow-hidden flex flex-col justify-between">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -mr-16 -mt-16" />
                    <div>
                        <h3 className="text-xs font-semibold text-teal-100 uppercase tracking-wider mb-4 relative">Upcoming Appointment</h3>
                        {upcomingApt ? (
                            <div className="relative">
                                <div className="text-3xl font-bold mb-1">{new Date(upcomingApt.date).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</div>
                                <div className="text-base font-medium opacity-90">{upcomingApt.time}</div>
                                <div className="mt-4 flex items-center gap-2 bg-white/20 w-fit px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest">
                                    <Clock size={12} />
                                    {upcomingApt.doctorName}
                                </div>
                                {typeof upcomingApt.queueNumber === 'number' && (
                                    <div className="mt-3 text-[11px] font-semibold text-teal-100">
                                        Queue #{upcomingApt.queueNumber}
                                        {typeof upcomingApt.nowServingNumber === 'number' ? ` • Now serving #${upcomingApt.nowServingNumber}` : ''}
                                        {typeof upcomingApt.peopleAhead === 'number' ? ` • ${upcomingApt.peopleAhead} ahead` : ''}
                                        {typeof upcomingApt.estimatedWaitMinutes === 'number' ? ` • ~${upcomingApt.estimatedWaitMinutes} min` : ''}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="relative opacity-60">
                                <p className="text-sm font-medium">No upcoming appointments scheduled.</p>
                            </div>
                        )}
                    </div>
                    <button 
                        onClick={() => setActiveView('APPOINTMENTS')}
                        className="mt-6 w-full bg-white text-[#0f766e] py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 hover:bg-teal-50 transition-all relative"
                    >
                        View All <ChevronRight size={18} />
                    </button>
                </div>
            </div>

            {/* Vitals Chart */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between mb-8">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900 tracking-tight">Blood Pressure Trends</h3>
                        <p className="text-slate-500 text-xs font-medium">Historical vitals tracking</p>
                    </div>
                    <div className="flex gap-4">
                        <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-[#3b8b88]" />
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Systolic</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Diastolic</span>
                        </div>
                    </div>
                </div>
                <div className="h-[280px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={vitalsData}>
                            <defs>
                                <linearGradient id="colorSystolic" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#3b8b88" stopOpacity={0.1}/>
                                    <stop offset="95%" stopColor="#3b8b88" stopOpacity={0}/>
                                </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                            <XAxis 
                                dataKey="date" 
                                axisLine={false} 
                                tickLine={false} 
                                tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 600 }}
                                dy={10}
                            />
                            <YAxis 
                                axisLine={false} 
                                tickLine={false} 
                                tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 600 }}
                            />
                            <Tooltip 
                                contentStyle={{ 
                                    borderRadius: '12px', 
                                    border: 'none', 
                                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                                    padding: '12px'
                                }}
                            />
                            <Area 
                                type="monotone" 
                                dataKey="systolic" 
                                stroke="#3b8b88" 
                                strokeWidth={3}
                                fillOpacity={1} 
                                fill="url(#colorSystolic)" 
                            />
                            <Area 
                                type="monotone" 
                                dataKey="diastolic" 
                                stroke="#cbd5e1" 
                                strokeWidth={3}
                                fill="transparent"
                            />
                        </AreaChart>
                    </ResponsiveContainer>
                </div>
            </div>
        </div>
    );
};

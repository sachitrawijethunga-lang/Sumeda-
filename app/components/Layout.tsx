
import React, { useEffect, useMemo, useState } from 'react';
import { Role } from '../types';
import { 
    Users, 
    FileText, 
    LogOut, 
    LayoutDashboard, 
    Pill, 
    Package, 
    ShieldCheck, 
    Settings, 
    Calendar, 
    Clock,
    Search
} from 'lucide-react';

interface LayoutProps {
    role: Role;
    onLogout: () => void;
    currentView: string;
    onChangeView: (view: any) => void;
    children: React.ReactNode;
    userName: string;
}

export const Layout: React.FC<LayoutProps> = ({ role, onLogout, currentView, onChangeView, children, userName }) => {
    const [now, setNow] = useState(new Date());
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    const profileRoleTitle = useMemo(() => {
        switch (role) {
            case Role.ADMIN:
                return 'Clinical Manager';
            case Role.DOCTOR:
                return 'Doctor';
            case Role.NURSE:
                return 'Nurse';
            case Role.PATIENT:
                return 'Patient';
            default:
                return 'Profile';
        }
    }, [role]);

    useEffect(() => {
        const timer = window.setInterval(() => setNow(new Date()), 1000);
        return () => window.clearInterval(timer);
    }, []);

    const dateLabel = useMemo(() => now.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    }), [now]);

    const timeLabel = useMemo(() => now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
    }), [now]);
    
    const getMenuItems = () => {
        const common = [
            { id: 'DASHBOARD', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'PATIENT_LIST', label: 'Patient Registry', icon: Search }
        ];
        switch (role) {
            case Role.NURSE:
                return [
                    ...common,
                    { id: 'APPOINTMENT_MANAGER', label: 'Appointments', icon: Calendar },
                    { id: 'SCHEDULE_MANAGER', label: 'Doctor Rosters', icon: Clock },
                    { id: 'DISPENSING', label: 'Pharmacy', icon: Pill },
                ];
            case Role.DOCTOR:
                return [
                    ...common,
                    { id: 'APPOINTMENT_MANAGER', label: 'Appointments', icon: Calendar },
                    { id: 'CERTIFICATES_REFERRALS', label: 'Certificates & Referrals', icon: FileText },
                ];
            case Role.ADMIN:
                return [
                    ...common,
                    { id: 'APPOINTMENT_MANAGER', label: 'Appointments', icon: Calendar },
                    { id: 'SCHEDULE_MANAGER', label: 'Doctor Rosters', icon: Clock },
                    { id: 'STOCK_MANAGEMENT', label: 'Inventory', icon: Package },
                    { id: 'ADMIN_REPORTS', label: 'Analytics', icon: FileText },
                    { id: 'ADMIN_CONFIG', label: 'System Config', icon: Settings },
                ];
            default: return common;
        }
    };

    return (
        <div className="flex h-screen bg-[#F1F5F9] overflow-hidden font-sans selection:bg-[#0f766e] selection:text-white">
            <div
                className={`fixed inset-0 z-30 bg-slate-950/40 transition-opacity md:hidden ${mobileMenuOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden={!mobileMenuOpen}
            />
            {/* Sidebar */}
            <aside className={`fixed inset-y-0 left-0 z-40 flex w-72 -translate-x-full flex-col border-r border-[#102a3a] bg-[#102a3a] text-slate-300 transition-transform md:static md:z-20 md:w-64 md:translate-x-0 ${mobileMenuOpen ? 'translate-x-0' : ''}`}>
                <div className="p-6 border-b border-white/10">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                        <div className="w-9 h-9 bg-transparent border border-white/20 rounded-lg flex items-center justify-center text-white shadow-sm">
                            <ShieldCheck size={20} />
                        </div>
                        <div className="flex flex-col">
                            <span className="text-white font-bold text-lg tracking-tight leading-none">EMR<span className="text-teal-400">Flex</span></span>
                            <span className="mt-1 text-xs font-medium text-slate-400">Integrated Care</span>
                        </div>
                        </div>
                        <button type="button" onClick={() => setMobileMenuOpen(false)} className="btn-ghost px-3 py-2 text-slate-300 md:hidden">Close</button>
                    </div>
                </div>

                <nav className="flex-1 p-4 space-y-1 overflow-y-auto custom-scrollbar">
                    <div className="mb-4 px-3 text-xs font-semibold text-slate-500">Main Menu</div>
                    {getMenuItems().map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                                onChangeView(item.id);
                                setMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl transition-all duration-200 group ${
                                currentView === item.id 
                                ? 'bg-[#3b8b88] text-white font-semibold' 
                                : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }`}
                        >
                            <div className="flex items-center gap-3">
                                <item.icon size={18} className={currentView === item.id ? 'text-white' : 'text-slate-400 group-hover:text-white transition-colors'} />
                                <span className="text-sm">{item.label}</span>
                            </div>
                        </button>
                    ))}
                </nav>

                <div className="p-4 border-t border-white/10">
                    <div className="mb-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                        <div className="text-xs font-semibold text-slate-500">Current Time</div>
                        <div className="mt-1 text-xs font-semibold text-white">{dateLabel}</div>
                        <div className="text-[11px] font-bold text-teal-300 tracking-wide">{timeLabel}</div>
                    </div>
                    <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-10 h-10 rounded-xl bg-white/10 text-white flex items-center justify-center font-bold text-sm">
                                {userName?.charAt(0) || '?'}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="text-xs font-bold text-white whitespace-normal break-words leading-tight">{profileRoleTitle}</div>
                                <div className="mt-0.5 whitespace-normal break-words text-xs font-medium leading-tight text-slate-300">{userName}</div>
                            </div>
                        </div>
                        <button 
                            type="button"
                            onClick={onLogout}
                            className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-transparent text-slate-400 hover:text-white rounded-lg transition-all text-xs font-semibold border border-white/20 hover:border-white/40 hover:bg-white/10"
                        >
                            <LogOut size={14} />
                            Sign Out
                        </button>
                    </div>
                </div>
            </aside>

            {/* Main Content */}
            <div className="flex-1 flex flex-col overflow-hidden">
                <div className="no-print border-b border-slate-200 bg-white px-3 py-3 md:hidden">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <div className="text-sm font-semibold text-slate-900">EMRFlex</div>
                            <div className="text-xs text-slate-500">{profileRoleTitle}</div>
                        </div>
                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen(true)}
                            className="btn-secondary px-3 py-2 text-xs"
                        >
                            Menu
                        </button>
                    </div>
                </div>
                <main className="relative flex-1 overflow-auto p-4 sm:p-6 md:p-8 custom-scrollbar">
                    <div className="max-w-[1400px] mx-auto">
                        {children}
                    </div>
                </main>
            </div>
        </div>
    );
};

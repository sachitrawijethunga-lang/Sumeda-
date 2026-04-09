
import React from 'react';
import { 
    Heart, 
    Calendar, 
    FileText, 
    Pill, 
    User, 
    LogOut, 
    Clock, 
    Activity, 
    FlaskConical
} from 'lucide-react';
import { Patient } from '../../types';

export type PortalView = 'DASHBOARD' | 'RECORDS' | 'PRESCRIPTIONS' | 'DOCUMENTS' | 'PROFILE' | 'APPOINTMENTS' | 'INVESTIGATIONS';

interface PortalSidebarProps {
    patient: Patient;
    activeView: PortalView;
    setActiveView: (view: PortalView) => void;
    onLogout: () => void;
    mobileOpen?: boolean;
    onCloseMobile?: () => void;
}

export const PortalSidebar: React.FC<PortalSidebarProps> = ({ patient, activeView, setActiveView, onLogout, mobileOpen = false, onCloseMobile }) => {
    const navItems = [
        { id: 'DASHBOARD', label: 'Overview', icon: Activity },
        { id: 'APPOINTMENTS', label: 'Appointments', icon: Calendar },
        { id: 'RECORDS', label: 'Medical History', icon: Clock },
        { id: 'PRESCRIPTIONS', label: 'Prescriptions', icon: Pill },
        { id: 'INVESTIGATIONS', label: 'Investigations', icon: FlaskConical },
        { id: 'DOCUMENTS', label: 'Documents', icon: FileText },
        { id: 'PROFILE', label: 'My Profile', icon: User },
    ];

    return (
        <>
        <div
            className={`fixed inset-0 z-30 bg-slate-950/40 transition-opacity md:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            onClick={onCloseMobile}
            aria-hidden={!mobileOpen}
        />
        <div className={`fixed inset-y-0 left-0 z-40 flex h-screen w-72 flex-col border-r border-[#1a3a4f] bg-[#102a3a] text-slate-300 transition-transform md:static md:min-h-screen md:h-auto md:w-64 md:shrink-0 md:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
            <div className="p-6 border-b border-[#1a3a4f]">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-[#3b8b88] rounded-lg flex items-center justify-center text-white shadow-sm">
                        <Heart size={20} fill="currentColor" />
                    </div>
                    <div className="flex flex-col">
                        <span className="text-white font-bold text-lg tracking-tight leading-none">EMR<span className="text-[#3b8b88]">Flex</span></span>
                        <span className="mt-1 text-xs font-medium text-slate-400">Patient Portal</span>
                    </div>
                </div>
                    <button type="button" onClick={onCloseMobile} className="btn-ghost px-3 py-2 text-slate-300 md:hidden">Close</button>
                </div>
            </div>

            <nav className="flex-1 p-4 space-y-1 overflow-y-auto custom-scrollbar">
                <div className="mb-4 px-3 text-xs font-semibold text-slate-500">Main Menu</div>
                {navItems.map(item => (
                    <button
                        type="button"
                        key={item.id}
                        onClick={() => {
                            setActiveView(item.id as PortalView);
                            onCloseMobile?.();
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl transition-all duration-200 group ${
                            activeView === item.id 
                            ? 'bg-[#1a3a4f] text-white font-semibold' 
                            : 'text-slate-400 hover:bg-[#1a3a4f] hover:text-slate-200'
                        }`}
                    >
                        <div className="flex items-center gap-3">
                            <item.icon size={18} className={activeView === item.id ? 'text-[#3b8b88]' : 'text-slate-500 group-hover:text-slate-300 transition-colors'} />
                            <span className="text-sm">{item.label}</span>
                        </div>
                        {activeView === item.id && <div className="w-1.5 h-1.5 rounded-full bg-[#3b8b88]" />}
                    </button>
                ))}
            </nav>

            <div className="p-4 border-t border-[#1a3a4f]">
                <div className="bg-[#1a3a4f] rounded-2xl p-4 border border-[#234b66]">
                    <div className="flex items-center gap-3 mb-4">
                            <div className="w-10 h-10 rounded-xl bg-[#3b8b88] text-white flex items-center justify-center font-bold text-sm">
                                {patient.fullName?.charAt(0) || '?'}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="text-xs font-bold text-white whitespace-normal break-words leading-tight">{patient.fullName}</div>
                            <div className="text-xs text-slate-400 font-medium">Patient</div>
                            </div>
                        </div>
                    <button 
                        type="button"
                        onClick={onLogout}
                        className="w-full flex items-center justify-center gap-2 rounded-lg border border-[#234b66] bg-[#102a3a] px-3 py-2 text-sm font-semibold text-slate-300 transition-all hover:border-rose-900 hover:bg-rose-950/30 hover:text-rose-400"
                    >
                        <LogOut size={14} />
                        Sign Out
                    </button>
                </div>
            </div>
        </div>
        </>
    );
};

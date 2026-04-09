
import React, { useState } from 'react';
import { DoctorSchedule, WorkingDay } from '../types';
import { Calendar, Clock, Plus, Trash2, User, Save, AlertCircle } from 'lucide-react';

type DoctorRosterItem = {
    uid: string;
    name: string;
    active?: boolean;
};

interface ScheduleManagerProps {
    schedules: DoctorSchedule[];
    onSave: (schedules: DoctorSchedule[]) => void;
    doctors: DoctorRosterItem[];
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const ScheduleManager: React.FC<ScheduleManagerProps> = ({ schedules, onSave, doctors }) => {
    const [localSchedules, setLocalSchedules] = useState<DoctorSchedule[]>(schedules);
    const [saveMessage, setSaveMessage] = useState<string | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const activeDoctors = React.useMemo(
        () => doctors.filter(doc => doc.active !== false),
        [doctors]
    );
    const [selectedDoctor, setSelectedDoctor] = useState<string>(activeDoctors[0]?.name || '');
    const [doctorRoster, setDoctorRoster] = useState<DoctorRosterItem[]>(activeDoctors);

    React.useEffect(() => {
        setDoctorRoster(activeDoctors);
        if (!activeDoctors.some(doc => doc.name === selectedDoctor)) {
            setSelectedDoctor(activeDoctors[0]?.name || '');
        }
    }, [activeDoctors, selectedDoctor]);

    const currentSchedule = localSchedules.find(s => s.doctorName === selectedDoctor) || { doctorName: selectedDoctor, workingDays: [] };

    const handleAddDay = () => {
        if (!selectedDoctor) {
            return;
        }

        const newDay: WorkingDay = {
            dayOfWeek: 1,
            startTime: '09:00',
            endTime: '12:00',
            slotDuration: 20
        };
        
        const updatedSchedules = [...localSchedules];
        const index = updatedSchedules.findIndex(s => s.doctorName === selectedDoctor);
        
        if (index >= 0) {
            updatedSchedules[index] = {
                ...updatedSchedules[index],
                workingDays: [...updatedSchedules[index].workingDays, newDay]
            };
        } else {
            updatedSchedules.push({
                doctorName: selectedDoctor,
                workingDays: [newDay]
            });
        }
        
        setLocalSchedules(updatedSchedules);
    };

    const handleUpdateDay = (dayIndex: number, field: keyof WorkingDay, value: any) => {
        const updatedSchedules = [...localSchedules];
        const index = updatedSchedules.findIndex(s => s.doctorName === selectedDoctor);
        
        if (index >= 0) {
            const updatedDays = [...updatedSchedules[index].workingDays];
            updatedDays[dayIndex] = { ...updatedDays[dayIndex], [field]: value };
            updatedSchedules[index] = { ...updatedSchedules[index], workingDays: updatedDays };
            setLocalSchedules(updatedSchedules);
        }
    };

    const handleRemoveDay = (dayIndex: number) => {
        const updatedSchedules = [...localSchedules];
        const index = updatedSchedules.findIndex(s => s.doctorName === selectedDoctor);
        
        if (index >= 0) {
            const updatedDays = updatedSchedules[index].workingDays.filter((_, i) => i !== dayIndex);
            updatedSchedules[index] = { ...updatedSchedules[index], workingDays: updatedDays };
            setLocalSchedules(updatedSchedules);
        }
    };

    const handleSaveRosters = async (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        setSaveMessage(null);
        setSaveError(null);
        setIsSaving(true);
        try {
            await Promise.resolve(onSave(localSchedules));
            setSaveMessage('Rosters saved successfully.');
        } catch (error: any) {
            setSaveError(error?.message || 'Failed to save rosters. Please try again.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="space-y-8 animate-in fade-in duration-500">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                    <h2 className="flex items-center gap-3 text-3xl font-black tracking-tight text-slate-800">
                        <Calendar className="text-teal-600" /> Doctor Rostering
                    </h2>
                    <p className="text-slate-500 font-medium text-sm">Define weekly availability and consultation hours for each physician.</p>
                </div>
                <button 
                    type="button"
                    onClick={handleSaveRosters}
                    disabled={isSaving}
                    className="btn-primary px-8 py-4"
                >
                    <Save size={20} />
                    {isSaving ? 'Saving...' : 'Save Rosters'}
                </button>
            </div>

            {saveMessage && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
                    {saveMessage}
                </div>
            )}
            {saveError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                    {saveError}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
                {/* Doctor Selection */}
                <div className="space-y-4">
                    <h3 className="px-2 text-sm font-semibold text-slate-500">Select Physician</h3>
                    <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden">
                        {doctorRoster.map(doc => (
                            <div
                                key={doc.uid}
                                className={`w-full p-6 text-left flex items-center gap-4 transition-all border-b border-slate-50 last:border-0 ${
                                    selectedDoctor === doc.name ? 'bg-teal-50 text-teal-700' : 'hover:bg-slate-50 text-slate-600'
                                }`}
                            >
                                <button
                                    type="button"
                                    onClick={() => setSelectedDoctor(doc.name)}
                                    className="flex-1 flex items-center gap-4 text-left"
                                >
                                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                                        selectedDoctor === doc.name ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'
                                    }`}>
                                        <User size={20} />
                                    </div>
                                    <span className="text-sm font-bold tracking-tight">{doc.name}</span>
                                </button>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Schedule Editor */}
                <div className="lg:col-span-3 space-y-6">
                    <div className="flex items-center justify-between px-2">
                        <h3 className="text-sm font-semibold text-slate-500">Weekly Availability: {selectedDoctor}</h3>
                        <button 
                            type="button"
                            onClick={handleAddDay}
                            className="btn-ghost px-2 py-2 text-sm text-teal-700"
                        >
                            <Plus size={14} /> Add Availability
                        </button>
                    </div>

                    <div className="space-y-4">
                        {currentSchedule.workingDays.map((day, idx) => (
                            <div key={idx} className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm flex flex-wrap items-center gap-6 group">
                                <div className="flex-1 min-w-[200px]">
                                    <label className="mb-2 block text-xs font-semibold text-slate-500">Day of Week</label>
                                    <select 
                                        className="field-input bg-slate-50 p-3 font-semibold text-slate-800"
                                        value={day.dayOfWeek}
                                        onChange={e => handleUpdateDay(idx, 'dayOfWeek', parseInt(e.target.value))}
                                    >
                                        {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
                                    </select>
                                </div>

                                <div className="flex-1 min-w-[150px]">
                                    <label className="mb-2 block text-xs font-semibold text-slate-500">Start Time</label>
                                    <div className="relative">
                                        <Clock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                                        <input 
                                            type="time" 
                                            className="field-input bg-slate-50 p-3 pl-10 font-semibold text-slate-800"
                                            value={day.startTime}
                                            onChange={e => handleUpdateDay(idx, 'startTime', e.target.value)}
                                        />
                                    </div>
                                </div>

                                <div className="flex-1 min-w-[150px]">
                                    <label className="mb-2 block text-xs font-semibold text-slate-500">End Time</label>
                                    <div className="relative">
                                        <Clock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                                        <input 
                                            type="time" 
                                            className="field-input bg-slate-50 p-3 pl-10 font-semibold text-slate-800"
                                            value={day.endTime}
                                            onChange={e => handleUpdateDay(idx, 'endTime', e.target.value)}
                                        />
                                    </div>
                                </div>

                                <div className="w-32">
                                    <label className="mb-2 block text-xs font-semibold text-slate-500">Slot (Min)</label>
                                    <input 
                                        type="number" 
                                        min="1"
                                        className="field-input bg-slate-50 p-3 font-semibold text-slate-800"
                                        value={day.slotDuration}
                                        onChange={e => handleUpdateDay(idx, 'slotDuration', parseInt(e.target.value))}
                                    />
                                </div>

                                <button 
                                    type="button"
                                    onClick={() => handleRemoveDay(idx)}
                                    className="btn-icon self-end mb-1 hover:bg-red-50 hover:text-red-500"
                                >
                                    <Trash2 size={20} />
                                </button>
                            </div>
                        ))}

                        {currentSchedule.workingDays.length === 0 && (
                            <div className="rounded-[40px] border-2 border-dashed border-slate-200 bg-slate-50 p-20 text-center">
                                <AlertCircle size={48} className="mx-auto text-slate-300 mb-4" />
                                <h3 className="text-xl font-black tracking-tight text-slate-400">No Schedule Set</h3>
                                <p className="text-slate-400 mt-2">This physician currently has no defined working hours.</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

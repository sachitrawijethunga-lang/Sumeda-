
import React from 'react';
import { PhysicalExam } from '../types';

interface SystemicExaminationSectionProps {
    physicalExam: PhysicalExam;
    setPhysicalExam: (val: PhysicalExam) => void;
}

export const SystemicExaminationSection: React.FC<SystemicExaminationSectionProps> = ({
    physicalExam,
    setPhysicalExam
}) => {
    const normals: Record<string, string> = {
        generalAppearance: 'Well-nourished, no pallor, no icterus, no edema',
        cvs: 'S1 S2 heard, no murmurs',
        respiratory: 'Vesicular breath sounds, no added sounds',
        abdomen: 'Soft, non-tender, no organomegaly',
        cns: 'Conscious, oriented, no focal neurological deficits',
        musculoskeletal: 'Full range of motion, normal power',
        focusedExam: 'Normal'
    };

    const handleNormalReset = () => {
        setPhysicalExam({ ...normals, focusedExam: '' } as any);
    };

    return (
        <div className="space-y-8 pt-10 border-t border-slate-100">
            <div className="flex justify-between items-center">
                <h3 className="font-black text-slate-800 text-lg tracking-tight">Systemic Examination</h3>
                <button 
                    onClick={handleNormalReset} 
                    className="px-5 py-2 bg-teal-50 text-teal-700 font-black rounded-lg text-[10px] transition-all hover:bg-teal-100 uppercase tracking-widest"
                >
                    Normal Reset
                </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {Object.entries(physicalExam).map(([key, val]) => (
                    <div key={key} className="space-y-2">
                        <div className="flex justify-between items-center">
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">{key.replace(/([A-Z])/g, ' $1')}</label>
                            <button 
                                onClick={() => setPhysicalExam({...physicalExam, [key]: normals[key] || 'Normal'})}
                                className="text-[9px] font-black text-teal-600 uppercase hover:underline"
                            >
                                Normal
                            </button>
                        </div>
                        <textarea 
                            rows={2} 
                            className="w-full border border-slate-200 rounded-2xl p-4 text-sm outline-none transition-all shadow-sm focus:ring-4 focus:ring-teal-50" 
                            value={val as string} 
                            onChange={e => setPhysicalExam({...physicalExam, [key]: e.target.value})} 
                        />
                    </div>
                ))}
            </div>
        </div>
    );
};

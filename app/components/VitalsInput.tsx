
import React from 'react';

interface VitalsInputProps {
    label: string;
    unit: string;
    value: number | string | undefined;
    onChange?: (val: any) => void;
    onBlur?: () => void;
    disabled?: boolean;
    step?: string;
    type?: string;
    min?: number;
    max?: number;
    error?: string;
}

export const VitalsInput: React.FC<VitalsInputProps> = ({ label, unit, value, onChange, onBlur, disabled, step = "1", type, min, max, error }) => (
    <div className="space-y-2">
        <label className="field-label ml-1">{label} ({unit})</label>
        <input 
            type={type || (typeof value === 'number' ? 'number' : 'text')}
            step={step}
            min={min}
            max={max}
            disabled={disabled}
            onBlur={onBlur}
            className={`field-input font-semibold ${disabled ? 'bg-slate-50 border-slate-100 text-slate-400' : error ? 'border-red-400 bg-red-50 text-slate-900 focus:border-red-500 focus:ring-red-50' : 'text-slate-900'}`}
            value={value || ''} 
            onChange={e => {
                if (type === 'number' || typeof value === 'number') {
                    const raw = e.target.value;
                    if (raw === '') {
                        onChange?.(undefined);
                        return;
                    }
                    onChange?.(Number(raw));
                    return;
                }
                onChange?.(e.target.value);
            }} 
        />
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    </div>
);

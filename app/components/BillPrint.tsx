
import React from 'react';
import { Visit, Patient, Prescription, Medication } from '../types';
import { CLINIC_NAME } from '../constants';

interface BillPrintProps {
    visit: Visit;
    patient: Patient;
    prescriptions: Prescription[];
    drugStocks: Medication[];
    type: 'normal' | 'thermal';
}

export const BillPrint: React.FC<BillPrintProps> = ({ visit, patient, prescriptions, drugStocks, type }) => {
    const billablePrescriptions = prescriptions.filter((rx) => !rx.isExternalPrescription);
    const externalPrescriptions = prescriptions.filter((rx) => rx.isExternalPrescription);

    const calculateTotal = () => {
        let drugTotal = 0;
        billablePrescriptions.forEach(rx => {
            const drug = drugStocks.find(d => d.name === rx.medicationName && d.strength === rx.strength && d.form === rx.form);
            if (drug) {
                drugTotal += drug.sellingPrice * (rx.qtyDispensed || 0);
            }
        });
        return drugTotal + (visit.doctorCharge || 0);
    };

    const total = calculateTotal();
    const date = new Date(visit.date).toLocaleString();

    if (type === 'thermal') {
        return (
            <div className="bg-white text-black p-4 font-mono text-[12px] w-[300px] mx-auto border border-gray-200">
                <div className="text-center font-black text-[16px] mb-1 uppercase">{CLINIC_NAME}</div>
                <div className="text-center mb-2 border-b border-dashed border-black pb-2 italic">Official Receipt</div>
                
                <div className="flex justify-between mb-1">
                    <span>Date:</span>
                    <span>{date.split(',')[0]}</span>
                </div>
                <div className="flex justify-between mb-1">
                    <span>Time:</span>
                    <span>{date.split(',')[1]}</span>
                </div>
                <div className="flex justify-between mb-1">
                    <span>Patient:</span>
                    <span className="font-bold">{patient.fullName}</span>
                </div>
                <div className="flex justify-between mb-2">
                    <span>Ref:</span>
                    <span>{patient.patientNumber}</span>
                </div>

                <div className="border-b border-dashed border-black mb-2"></div>

                <div className="mb-2">
                    <div className="flex justify-between font-bold mb-1">
                        <span>Description</span>
                        <span>Amount</span>
                    </div>
                    <div className="flex justify-between mb-1">
                        <span>Consultation</span>
                        <span>{visit.doctorCharge?.toFixed(2)}</span>
                    </div>
                    {billablePrescriptions.map((rx, idx) => {
                        const drug = drugStocks.find(d => d.name === rx.medicationName && d.strength === rx.strength && d.form === rx.form);
                        const price = drug?.sellingPrice || 0;
                        const subtotal = price * (rx.qtyDispensed || 0);
                        return (
                            <div key={idx} className="mb-1">
                                <div className="flex justify-between">
                                    <span>{rx.medicationName} {rx.strength}</span>
                                    <span>{subtotal.toFixed(2)}</span>
                                </div>
                                <div className="text-[10px] opacity-70 pl-2">
                                    {rx.qtyDispensed} x {price.toFixed(2)}
                                </div>
                            </div>
                        );
                    })}
                    {externalPrescriptions.length > 0 && (
                        <div className="mt-2 text-[10px] italic opacity-80">
                            External prescriptions supplied by patient are not billed.
                        </div>
                    )}
                </div>

                <div className="border-b border-dashed border-black mb-2"></div>

                <div className="flex justify-between font-black text-[14px] mb-4">
                    <span>GRAND TOTAL</span>
                    <span>LKR {total.toFixed(2)}</span>
                </div>

                <div className="text-center text-[10px] italic mt-4">
                    Thank you for choosing {CLINIC_NAME}.<br/>
                    Get well soon!
                </div>
            </div>
        );
    }

    return (
        <div className="bg-white text-slate-800 p-12 max-w-2xl mx-auto shadow-2xl rounded-[40px] border border-slate-100">
            <div className="flex justify-between items-start mb-12">
                <div>
                    <h1 className="text-3xl font-black text-slate-900 tracking-tighter uppercase">{CLINIC_NAME}</h1>
                    <p className="text-slate-400 font-black text-[10px] uppercase tracking-widest mt-1">Healthcare Excellence</p>
                </div>
                <div className="text-right">
                    <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">Invoice</h2>
                    <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">#{visit.id.split('-').pop()}</p>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-12 mb-12">
                <div>
                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Bill To</h3>
                    <div className="font-black text-slate-800 text-lg">{patient.fullName}</div>
                    <div className="text-slate-500 text-xs font-medium">{patient.address}</div>
                    <div className="text-slate-500 text-xs font-medium">{patient.contactNumber}</div>
                    <div className="mt-2 text-teal-600 font-black text-[10px] uppercase tracking-widest">Ref: {patient.patientNumber}</div>
                </div>
                <div className="text-right">
                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Details</h3>
                    <div className="text-slate-800 font-bold text-sm">Date: {date}</div>
                    <div className="text-slate-800 font-bold text-sm">Doctor: {visit.assignedDoctorName}</div>
                    <div className="text-slate-800 font-bold text-sm">Visit Type: {visit.visitType}</div>
                </div>
            </div>

            <table className="w-full mb-12">
                <thead>
                    <tr className="border-b-2 border-slate-900">
                        <th className="text-left py-4 text-[10px] font-black uppercase tracking-widest text-slate-400">Description</th>
                        <th className="text-center py-4 text-[10px] font-black uppercase tracking-widest text-slate-400">Qty</th>
                        <th className="text-right py-4 text-[10px] font-black uppercase tracking-widest text-slate-400">Unit Price</th>
                        <th className="text-right py-4 text-[10px] font-black uppercase tracking-widest text-slate-400">Total</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                    <tr>
                        <td className="py-4 font-bold text-slate-800">Doctor's Consultation Fee</td>
                        <td className="py-4 text-center font-bold text-slate-500">1</td>
                        <td className="py-4 text-right font-bold text-slate-500">{visit.doctorCharge?.toFixed(2)}</td>
                        <td className="py-4 text-right font-black text-slate-800">{visit.doctorCharge?.toFixed(2)}</td>
                    </tr>
                    {billablePrescriptions.map((rx, idx) => {
                        const drug = drugStocks.find(d => d.name === rx.medicationName && d.strength === rx.strength && d.form === rx.form);
                        const price = drug?.sellingPrice || 0;
                        const subtotal = price * (rx.qtyDispensed || 0);
                        return (
                            <tr key={idx}>
                                <td className="py-4">
                                    <div className="font-bold text-slate-800">{rx.medicationName} {rx.strength}</div>
                                    <div className="text-[10px] text-slate-400 font-bold uppercase">{rx.dosage} — {rx.frequency}</div>
                                </td>
                                <td className="py-4 text-center font-bold text-slate-500">{rx.qtyDispensed}</td>
                                <td className="py-4 text-right font-bold text-slate-500">{price.toFixed(2)}</td>
                                <td className="py-4 text-right font-black text-slate-800">{subtotal.toFixed(2)}</td>
                            </tr>
                        );
                    })}
                    {externalPrescriptions.map((rx, idx) => (
                        <tr key={`external-${idx}`}>
                            <td className="py-4">
                                <div className="font-bold text-slate-800">{rx.medicationName} {rx.strength}</div>
                                <div className="text-[10px] text-amber-600 font-bold uppercase">External purchase (not billed)</div>
                            </td>
                            <td className="py-4 text-center font-bold text-slate-500">-</td>
                            <td className="py-4 text-right font-bold text-slate-500">0.00</td>
                            <td className="py-4 text-right font-black text-slate-800">0.00</td>
                        </tr>
                    ))}
                </tbody>
            </table>

            <div className="flex justify-end">
                <div className="w-64 space-y-3">
                    <div className="flex justify-between text-xs font-bold text-slate-400 uppercase tracking-widest">
                        <span>Subtotal</span>
                        <span className="text-slate-800">LKR {total.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-slate-400 uppercase tracking-widest">
                        <span>Tax (0%)</span>
                        <span className="text-slate-800">0.00</span>
                    </div>
                    <div className="h-px bg-slate-200 my-4"></div>
                    <div className="flex justify-between text-lg font-black text-slate-900 uppercase tracking-tight">
                        <span>Total</span>
                        <span className="text-teal-600">LKR {total.toFixed(2)}</span>
                    </div>
                </div>
            </div>

            <div className="mt-20 pt-8 border-t border-slate-50 text-center">
                <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">This is a computer generated document.</p>
            </div>
        </div>
    );
};

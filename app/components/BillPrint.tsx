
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
                <div className="mb-1 text-center text-[16px] font-black">{CLINIC_NAME}</div>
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
                                <div className="pl-2 text-[11px] opacity-70">
                                    {rx.qtyDispensed} x {price.toFixed(2)}
                                </div>
                            </div>
                        );
                    })}
                    {externalPrescriptions.length > 0 && (
                        <div className="mt-2 text-[11px] italic opacity-80">
                            External prescriptions supplied by patient are not billed.
                        </div>
                    )}
                </div>

                <div className="border-b border-dashed border-black mb-2"></div>

                <div className="flex justify-between font-black text-[14px] mb-4">
                    <span>GRAND TOTAL</span>
                    <span>LKR {total.toFixed(2)}</span>
                </div>

                <div className="mt-4 text-center text-[11px] italic">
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
                    <h1 className="text-3xl font-black tracking-tighter text-slate-900">{CLINIC_NAME}</h1>
                    <p className="mt-1 text-xs font-semibold text-slate-500">Healthcare billing summary</p>
                </div>
                <div className="text-right">
                    <h2 className="text-xl font-black tracking-tight text-slate-800">Invoice</h2>
                    <p className="text-xs font-semibold text-slate-500">#{visit.id.split('-').pop()}</p>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-12 mb-12">
                <div>
                    <h3 className="mb-3 text-sm font-semibold text-slate-500">Bill to</h3>
                    <div className="font-black text-slate-800 text-lg">{patient.fullName}</div>
                    <div className="text-slate-500 text-xs font-medium">{patient.address}</div>
                    <div className="text-slate-500 text-xs font-medium">{patient.contactNumber}</div>
                    <div className="mt-2 text-xs font-semibold text-teal-700">Ref: {patient.patientNumber}</div>
                </div>
                <div className="text-right">
                    <h3 className="mb-3 text-sm font-semibold text-slate-500">Details</h3>
                    <div className="text-slate-800 font-bold text-sm">Date: {date}</div>
                    <div className="text-slate-800 font-bold text-sm">Doctor: {visit.assignedDoctorName}</div>
                    <div className="text-slate-800 font-bold text-sm">Visit Type: {visit.visitType}</div>
                </div>
            </div>

            <table className="w-full mb-12">
                <thead>
                    <tr className="border-b-2 border-slate-900">
                        <th className="py-4 text-left text-xs font-semibold text-slate-500">Description</th>
                        <th className="py-4 text-center text-xs font-semibold text-slate-500">Qty</th>
                        <th className="py-4 text-right text-xs font-semibold text-slate-500">Unit Price</th>
                        <th className="py-4 text-right text-xs font-semibold text-slate-500">Total</th>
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
                                    <div className="text-xs font-medium text-slate-500">{rx.dosage} — {rx.frequency}</div>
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
                                <div className="text-xs font-medium text-amber-700">External purchase (not billed)</div>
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
                    <div className="flex justify-between text-sm font-semibold text-slate-500">
                        <span>Subtotal</span>
                        <span className="text-slate-800">LKR {total.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-sm font-semibold text-slate-500">
                        <span>Tax (0%)</span>
                        <span className="text-slate-800">0.00</span>
                    </div>
                    <div className="h-px bg-slate-200 my-4"></div>
                    <div className="flex justify-between text-lg font-black tracking-tight text-slate-900">
                        <span>Total</span>
                        <span className="text-teal-600">LKR {total.toFixed(2)}</span>
                    </div>
                </div>
            </div>

            <div className="mt-20 pt-8 border-t border-slate-50 text-center">
                <p className="text-xs font-medium text-slate-500">This is a computer generated document.</p>
            </div>
        </div>
    );
};

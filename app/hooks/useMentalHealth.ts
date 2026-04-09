
import { useState, useEffect } from 'react';
import { MentalHealthAssessment, RiskCategory } from '../types';
import { MH_TOOLS } from '../constants';

export const useMentalHealth = (initialAssessments: MentalHealthAssessment[] = [], initialNotes: string = '') => {
    const [mhAssessments, setMhAssessments] = useState<MentalHealthAssessment[]>(initialAssessments);
    const [mhNotes, setMhNotes] = useState(initialNotes);
    const [selectedMHToolId, setSelectedMHToolId] = useState(MH_TOOLS[0].id);
    const [currentMHAnswers, setCurrentMHAnswers] = useState<Record<string, number>>({});

    useEffect(() => { setCurrentMHAnswers({}); }, [selectedMHToolId]);

    useEffect(() => {
        setMhAssessments(initialAssessments);
    }, [initialAssessments]);

    useEffect(() => {
        setMhNotes(initialNotes);
    }, [initialNotes]);

    const handleScoreMH = () => {
        const tool = MH_TOOLS.find(t => t.id === selectedMHToolId);
        if (!tool) return;
        const score = (Object.values(currentMHAnswers) as number[]).reduce((a, b) => a + b, 0);
        const band = tool.bands.find(b => score >= b.min && score <= b.max);
        const newAssessment: MentalHealthAssessment = {
            toolId: tool.id, 
            toolName: tool.name, 
            date: new Date().toISOString(),
            answers: { ...currentMHAnswers }, 
            totalScore: score, 
            riskBand: band?.label || 'Unknown', 
            riskCategory: band?.risk || RiskCategory.LOW
        };
        setMhAssessments(prev => [...prev, newAssessment]);
        setCurrentMHAnswers({});
    };

    return {
        mhAssessments,
        setMhAssessments,
        mhNotes,
        setMhNotes,
        selectedMHToolId,
        setSelectedMHToolId,
        currentMHAnswers,
        setCurrentMHAnswers,
        handleScoreMH
    };
};

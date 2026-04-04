
import React from 'react';
import { createPortal } from 'react-dom';

export const Portal: React.FC<{ children: React.ReactNode, id: string }> = ({ children, id }) => {
    const portalRoot = document.getElementById(id);
    if (!portalRoot) return null;
    return createPortal(children, portalRoot);
};

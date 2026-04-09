type VisibleVitalsConfig = {
  height: boolean;
  weight: boolean;
  bmi: boolean;
  [key: string]: boolean;
};

export const applyVisibleVitalsDependencyRules = <T extends VisibleVitalsConfig>(
  visibleVitals: T
): T => {
  const nextVisibleVitals = { ...visibleVitals };
  if (!nextVisibleVitals.height || !nextVisibleVitals.weight) {
    nextVisibleVitals.bmi = false;
  }
  return nextVisibleVitals as T;
};

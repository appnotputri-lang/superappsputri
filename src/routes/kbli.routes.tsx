import React from 'react';
import { KbliTools } from '../pages/KbliTools';
import { Kbli2025 } from '../pages/Kbli2025';

export const renderKbliRoute = (currentTab: string) => {
  if (currentTab === 'kbli_2025') {
    return <Kbli2025 />;
  }
  return <KbliTools activeKbliTab={currentTab} />;
};

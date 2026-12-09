import React from 'react';
import { KbliTools } from '../pages/KbliTools';
import { Kbli2025 } from '../pages/Kbli2025';
import { PetaShp } from '../pages/PetaShp';

export const renderKbliRoute = (currentTab: string, props?: any) => {
  if (currentTab === 'kbli_2025') {
    return <Kbli2025 />;
  }
  if (currentTab === 'peta_shp') {
    return <PetaShp companyData={props?.mergedData} />;
  }
  return <KbliTools activeKbliTab={currentTab} />;
};

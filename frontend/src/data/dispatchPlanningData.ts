/** Shared source for weekly-plan editors and direct work-order preparation. */
export {
  getStoredPlots,
  getStoredConstructionSites,
  getStoredConstructionTeams,
  getStoredTransportRoutes,
} from './locationCatalogData';
export type {
  AgriculturalPlotItem,
  ConstructionSiteItem,
  ConstructionTeamItem,
  TransportRouteItem,
} from './locationCatalogData';
export { getStoredJobs, getStoredStages } from './jobCatalogData';
export type { MasterJobItem, MasterStageItem, JobPlanType } from './jobCatalogData';

export const CONSTRUCTION_MACHINE_OPTIONS = [];

export const TRANSPORT_VEHICLE_OPTIONS = [];

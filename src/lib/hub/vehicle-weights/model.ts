export type BearingClass = 'BK1' | 'BK4';
export type Transport = 'material' | 'machine';
export type Origin = 'fordonskontrollen' | 'registration' | 'project' | 'manual';

export type Evidence = {
  origin: Origin;
  reference: string;
  verifiedOn?: string;
};

export type Axle = {
  technicalKg: number;
  driven?: boolean;
  twin?: boolean;
  air?: boolean;
};

export type AxleGroup = {first: number; count: 2 | 3; technicalKg: number};

export type Profile = {
  carrierKg: number;
  equipmentKg: number;
  emptyAxlesKg: number[];
  payloadShares: number[];
  evidence: Evidence;
};

export type Technical = {
  tareKg?: number;
  registeredKg?: number;
  registeredPayloadKg?: number;
  technicalKg?: number;
  trainKg?: number;
  towKg?: number;
  lengthMm?: number;
  axleCount?: number;
  axleGapsMm?: number[];
  axles?: Axle[];
  groups?: AxleGroup[];
  axleConfiguration?: string;
  body?: string;
  carrierIncluded?: boolean;
  carrierKg?: number;
  equipmentKg?: number;
  hitchType?: string;
  hitchToAxleMm?: number;
  hitchDKn?: number;
  hitchDcKn?: number;
  hitchSKg?: number;
  hitchVKn?: number;
  specialLimitKg?: number;
  restrictions?: string;
  firstRegistered?: string;
  profiles?: Partial<Record<Transport, Profile>>;
};

export type Asset = {
  id: string;
  reg: string;
  internal: string;
  kind: 'truck' | 'trailer';
  status: string;
  make: string;
  model: string;
  vin: string;
  description: string;
  suggested: boolean;
};

export type VehicleDetails = {
  scope?: 'include' | 'exclude';
  noTow?: boolean;
  machineOnly?: boolean;
  technical: Technical;
  evidence: Partial<Record<keyof Technical, Evidence>>;
};

export type Carrier = {id: string; name: string; kg: number; assumed: boolean};
export type Pair = {
  truck: string;
  trailer: string;
  rule?: 'fixed' | 'blocked' | 'current';
  label?: string;
  couplingKg?: number;
  gapMm?: number;
  zeroVertical?: boolean;
  bk4Over64?: boolean;
  lengthMm?: number;
  evidence?: Evidence;
};

export type Workspace = {
  version: number;
  assets: Asset[];
  config: Config;
};

export type Config = {
  vehicles: Record<string, VehicleDetails>;
  pairs: Pair[];
  carriers: Carrier[];
};

export type Scenario = {
  truck: string;
  trailer?: string;
  truckCarrier?: string;
  trailerCarrier?: string;
  truckCarrierKg?: number;
  trailerCarrierKg?: number;
  transport: Transport;
  specialBk4: boolean;
  date: string;
};

export const fieldLabels = {
  tareKg:'Tjänstevikt (kg)', registeredKg:'Registrerad totalvikt (kg)',
  registeredPayloadKg:'Registrerad maxlast (kg)', technicalKg:'Teknisk totalvikt (kg)',
  trainKg:'Maximal tågvikt (kg)', towKg:'Maximal släpvagnsvikt (kg)',
  lengthMm:'Fordonslängd (mm)', axleCount:'Antal axlar', axleGapsMm:'Axelavstånd i ordning (mm)',
  axles:'Axeltryck, drivning, dubbelmontage och luftfjädring', groups:'Tekniska boggi- och trippelaxelgränser',
  axleConfiguration:'Axelkonfiguration', body:'Karosstillägg',
  carrierIncluded:'Flak ingår i tjänstevikt', carrierKg:'Lastbärarens vikt (kg)', equipmentKg:'Tillkommande utrustning (kg)',
  hitchType:'Kopplingsanordning', hitchToAxleMm:'Kopplingspunkt till närmaste axel (mm)',
  hitchDKn:'D-värde (kN)', hitchDcKn:'Dc-värde (kN)', hitchSKg:'S-värde (kg)', hitchVKn:'V-värde (kN)',
  specialLimitKg:'Ytterligare bruttoviktsgräns (kg)', restrictions:'Särskilda begränsningar',
  firstRegistered:'Första registreringsdatum', profiles:'Uppmätta lastfördelningsprofiler',
} satisfies Record<keyof Technical,string>;

export const normalizeReg = (value: string) => value.trim().toUpperCase().replace(/\s/g, '');
export const inScope = (asset: Asset, config: Config) => {
  const details = config.vehicles[asset.id];
  if (details?.technical.registeredKg !== undefined && details.technical.registeredKg <= 3500) return false;
  const scope = details?.scope;
  return scope === 'include' || (scope !== 'exclude' && asset.suggested);
};
export const defaultDetails = (): VehicleDetails => ({technical:{},evidence:{}});

export function materialTrailerCarrier(config: Config, details?: VehicleDetails) {
  const technical = details?.technical;
  if (!technical || details?.machineOnly || (technical.carrierIncluded ?? technical.body === '10') ||
      !config.carriers.some(carrier => carrier.id === 'container-35-38-pair')) return;
  const axles = technical.axleCount ?? technical.axles?.length;
  if (axles === 4 || axles === 5) return 'container-35-38-pair';
  if (axles === 3) return 'grus';
}

export function defaultCarrier(workspace: Workspace, id: string, transport: Transport) {
  if (transport !== 'material') return;
  const details = workspace.config.vehicles[id];
  if (details?.technical.carrierIncluded === true) return;
  if (workspace.assets.find(asset => asset.id === id)?.kind === 'trailer') {
    const preset = materialTrailerCarrier(workspace.config, details);
    if (preset) return preset;
  }
  const body = details?.technical.body;
  if (body === '07' || body === '09') return 'grus';
}

export type BearingClass = 'BK1' | 'BK4';
export type RoadBearingClass = BearingClass | 'BK2' | 'BK3';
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

export type Carrier = {id: string; name: string; kg: number; assumed: boolean; vehicleKind?: Asset['kind']; transport?: Transport; source?: string};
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

export function hasNoSeparateCarrier(details?: VehicleDetails) {
  return Boolean(details?.machineOnly || (details?.technical.carrierIncluded ?? details?.technical.body === '10'));
}

export function vehiclePickerGroup(workspace: Workspace, asset: Asset) {
  const details = workspace.config.vehicles[asset.id];
  const technical = details?.technical;
  const axles = technical?.axleCount ?? technical?.axles?.length;
  if (asset.kind === 'truck') {
    if (hasNoSeparateCarrier(details)) return 'Fast flak';
    if (technical?.groups?.some(group => group.count === 3)) return 'Tridem';
    if (technical?.groups?.some(group => group.count === 2)) return 'Boggi';
    return 'Övriga lastbilar';
  }
  if (details?.machineOnly) return 'Maskinsläp';
  if (technical?.body === '10') {
    return axles === 3 && technical.hitchDcKn !== undefined ? 'Jiggar med fast flak' : 'Tippsläp';
  }
  if (hasNoSeparateCarrier(details)) return 'Släp med fast lastbärare';
  if (axles === 4 || axles === 5) return '2-burkars släp';
  if (axles === 3) return 'En lastbärare';
  return 'Övriga släp';
}

const pairedContainerId = 'container-35-38-pair';

export function carrierFits(carrier: Carrier, kind: Asset['kind']) {
  const appliesTo = carrier.id === pairedContainerId ? 'trailer' : carrier.vehicleKind;
  return appliesTo === undefined || kind === appliesTo;
}

export function materialTrailerCarrier(config: Config, details?: VehicleDetails) {
  const technical = details?.technical;
  if (!technical || hasNoSeparateCarrier(details) ||
      !config.carriers.some(carrier => carrier.id === pairedContainerId)) return;
  const axles = technical.axleCount ?? technical.axles?.length;
  if (axles === 4 || axles === 5) return pairedContainerId;
  if (axles === 3) return 'grus';
}

export function defaultCarrier(workspace: Workspace, id: string, transport: Transport) {
  const details = workspace.config.vehicles[id];
  if (hasNoSeparateCarrier(details)) return;
  if (workspace.assets.find(asset => asset.id === id)?.kind === 'trailer') {
    if (transport !== 'material') return;
    const preset = materialTrailerCarrier(workspace.config, details);
    if (preset) return preset;
  }
  const body = details?.technical.body;
  if (body === '07' || body === '09') return 'grus';
}

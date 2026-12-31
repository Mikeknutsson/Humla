// Shared catalogue for navigation, admin and request authorization.
export const basePermissions = [
  {
    "code": "kpi.read",
    "label": "Ekonomi och KPI",
    "description": "Ger läsbehörighet till ekonomiska KPI-underlag och rapporter för arbetsytan."
  },
  {
    "code": "kpi.manage",
    "label": "KPI-administration",
    "description": "Ger omfattande ändringsrättigheter till KPI, importer och regler. Inte kontohantering."
  },
  {
    "code": "fleet.read",
    "label": "Fordonsdata",
    "description": "Ger läsbehörighet till fordonsdata och TCO."
  },
  {
    "code": "transport.workspace.manage",
    "label": "Transportadministration",
    "description": "Ger tillgång till transportadministrationens gemensamma data och ändringsfunktioner."
  },
  {
    "code": "transport.documents.use",
    "label": "Transportdokument",
    "description": "Ger tillgång till transportdokument och dokumentdata."
  },
  {
    "code": "vehicle_weights.use",
    "label": "Fordonsvikter",
    "description": "Ger tillgång till viktberäkningar och fordonsunderlag."
  },
  {
    "code": "ton_price.use",
    "label": "Tonpriskalkyl",
    "description": "Ger tillgång till kalkyl och egna offerter."
  },
  {"code":"workshop.workspace.manage","label":"Verkstad & maskin – arbetsyta","description":"Skapa och hantera verkstadsärenden samt läsa objektkort. Ingen extra ekonomibehörighet."}
] as const;
export const dashboardFeatures = [
  {
    "id": "overview",
    "label": "Översikt",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi?view=overview",
    "api": []
  },
  {
    "id": "foreman",
    "label": "Mitt område / arbetsledarvy",
    "group": "Uppföljning",
    "base": "foreman",
    "href": "/kpi/mina-enheter",
    "api": []
  },
  {
    "id": "units",
    "label": "Alla enheter",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi?view=kpi",
    "api": []
  },
  {
    "id": "recycling",
    "label": "Sortergården",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi?view=kpi&cost_center=20",
    "api": []
  },
  {
    "id": "transport_economy",
    "label": "Transportekonomi",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi?view=kpi&cost_center=30",
    "api": []
  },
  {
    "id": "projects",
    "label": "Projekt",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi/projekt",
    "api": []
  },
  {
    "id": "machines",
    "label": "Maskiner",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi/maskiner",
    "api": []
  },
  {
    "id": "fleet",
    "label": "Fordon & TCO",
    "group": "Uppföljning",
    "base": "fleet",
    "href": "/kpi/fordon",
    "api": [
      "/api/hub/asset-tco",
      "/api/hub/fleet-comparison"
    ]
  },
  {
    "id": "workshop",
    "label": "Verkstadsekonomi",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi/verkstad",
    "api": []
  },
  {
    "id": "workorders",
    "label": "Arbetsorder",
    "group": "Uppföljning",
    "base": "read",
    "href": "/kpi/verkstad/arbetsorder",
    "api": []
  },
  {
    "id": "workshop_workspace",
    "label": "Verkstad & maskin",
    "group": "Moduler",
    "base": "workshopOps",
    "href": "/verkstad",
    "api": []
  },
  {
    "id": "budget",
    "label": "Budget & prognos",
    "group": "Styrning & ekonomi",
    "base": "manage",
    "href": "/kpi/budget",
    "api": []
  },
  {
    "id": "monthly",
    "label": "Månadsrapport",
    "group": "Rapporter",
    "base": "read",
    "href": "/kpi/manadsrapport",
    "api": [
      "/api/kpi/monthly-report"
    ]
  },
  {
    "id": "internal",
    "label": "Interna körningar",
    "group": "Rapporter",
    "base": "read",
    "href": "/kpi?view=internal",
    "api": [
      "/api/kpi/internal-transfers"
    ]
  },
  {
    "id": "payment",
    "label": "Betalningsprognos",
    "group": "Rapporter",
    "base": "manage",
    "href": "/kpi/betalningsprognos",
    "api": [
      "/api/kpi/payment-forecast"
    ]
  },
  {
    "id": "environment",
    "label": "Miljörapport Sortergården",
    "group": "Rapporter",
    "base": "manage",
    "href": "/kpi/sortergarden/arsrapport",
    "api": []
  },
  {
    "id": "lab_analysis",
    "label": "Analystolkare",
    "group": "Verktyg",
    "base": "manage",
    "href": "/kpi/verktyg/analystolkare",
    "api": []
  },
  {
    "id": "infill",
    "label": "Utfyllnad & analysbibliotek",
    "group": "Rapporter",
    "base": "manage",
    "href": "/kpi/sortergarden/utfyllnad",
    "api": []
  },
  {
    "id": "delivery",
    "label": "Leveranskontroll Sortergården",
    "group": "Rapporter",
    "base": "transport",
    "href": "/kpi/transportadministration/leveranskontroll",
    "api": []
  },
  {
    "id": "vehicle_cards",
    "label": "Fordonsunderlag",
    "group": "Verktyg",
    "base": "weights",
    "href": "/kpi/transportadministration/fordonsunderlag",
    "api": [
      "/api/kpi/fordonsunderlag"
    ]
  },
  {
    "id": "weights",
    "label": "Fordonsvikter",
    "group": "Verktyg",
    "base": "weights",
    "href": "/kpi/transportadministration/fordonsvikter",
    "api": [
      "/api/kpi/fordonsvikter"
    ]
  },
  {
    "id": "route",
    "label": "Ruttplanerare",
    "group": "Verktyg",
    "base": "route",
    "href": "/kpi/transportadministration/ruttplanering",
    "api": []
  },
  {
    "id": "ton_price",
    "label": "Tonpriskalkyl",
    "group": "Verktyg",
    "base": "tonPrice",
    "href": "/kpi/transportadministration/tonpriskalkyl",
    "api": []
  },
  {
    "id": "documents",
    "label": "Transportdokument",
    "group": "Verktyg",
    "base": "documents",
    "href": "/kpi/transportadministration/transportdokument",
    "api": []
  },
  {
    "id": "overtime",
    "label": "Övertid",
    "group": "Verktyg",
    "base": "transport",
    "href": "/kpi/transportadministration/overtid",
    "api": []
  },
  {
    "id": "price_bank",
    "label": "Prisbank",
    "group": "Verktyg",
    "base": "transport",
    "href": "/kpi/transportadministration/prisbank",
    "api": []
  },
  {
    "id": "settlement",
    "label": "Avräkningskontroll",
    "group": "Verktyg",
    "base": "transport",
    "href": "/kpi/transportadministration/avrakningskontroll",
    "api": [
      "/api/kpi/stena",
      "/api/kpi/stena-payout"
    ]
  },
  {
    "id": "material",
    "label": "Materialkontroll Johanssons",
    "group": "Verktyg",
    "base": "transport",
    "href": "/kpi/transportadministration/materialkontroll-johanssons",
    "api": [
      "/api/kpi/johansson-material"
    ]
  },
  {
    "id": "gravel",
    "label": "Leveransrapport grusmaterial",
    "group": "Verktyg",
    "base": "waste",
    "href": "/kpi/transportadministration/grusrapport",
    "api": [
      "/api/kpi/grusrapport"
    ]
  },
  {
    "id": "waste",
    "label": "Skapa avfallsrapport",
    "group": "Verktyg",
    "base": "waste",
    "href": "/kpi/transportadministration/avfallsrapport",
    "api": [
      "/api/kpi/avfallsrapport"
    ]
  },
  {
    "id": "control",
    "label": "Kontrollpanel",
    "group": "Administration",
    "base": "manage",
    "href": "/kpi/kontrollpanel",
    "api": [
      "/api/kpi/control-panel"
    ]
  },
  {
    "id": "import",
    "label": "Dataimport",
    "group": "Administration",
    "base": "manage",
    "href": "/kpi?view=import",
    "api": [
      "/api/kpi/import",
      "/api/kpi/parse"
    ]
  },
  {
    "id": "flintab",
    "label": "Import av fordonsvåg",
    "group": "Administration",
    "base": "manage",
    "href": "/kpi/import/flintab",
    "api": []
  },
  {
    "id": "history",
    "label": "Importhistorik",
    "group": "Administration",
    "base": "manage",
    "href": "/kpi?view=importhistorik",
    "api": []
  },
  {
    "id": "review",
    "label": "Granskning",
    "group": "Administration",
    "base": "read",
    "href": "/kpi?view=review",
    "api": [
      "/api/kpi/review"
    ]
  },
  {
    "id": "reconciliation",
    "label": "Avstämning & regler",
    "group": "Administration",
    "base": "read",
    "href": "/kpi/avstamning",
    "api": []
  },
  {
    "id": "transpa",
    "label": "TransPA-underlag",
    "group": "Administration",
    "base": "manage",
    "href": "/kpi?view=transpa",
    "api": []
  },
  {
    "id": "guide",
    "label": "KPI-guide",
    "group": "Administration",
    "base": "manage",
    "href": "/kpi?view=definitions",
    "api": []
  }
] as const;
export type FeatureId = typeof dashboardFeatures[number]['id'];
export type BaseCode = typeof basePermissions[number]['code'];
export type FeatureCode = `dashboard.feature.${FeatureId}`;
export const featureCode = (id:FeatureId):FeatureCode => `dashboard.feature.${id}`;
export type FeatureBases = Record<typeof dashboardFeatures[number]['base'],boolean>;
export function basesFor(role:string,permissions:Partial<Record<BaseCode,boolean>>,explicit:Partial<Record<BaseCode,boolean>> = {}):FeatureBases {
  const manage=!!permissions['kpi.manage'], transport=!!permissions['transport.workspace.manage'], documents=!!permissions['transport.documents.use'];
  return {workshopOps:!!permissions['workshop.workspace.manage'],read:!!permissions['kpi.read'],manage,fleet:!!permissions['fleet.read'],transport:manage||transport,documents:manage||documents,waste:manage||(transport&&documents),weights:manage||(explicit['vehicle_weights.use']??(!!permissions['vehicle_weights.use']||transport)),tonPrice:!!permissions['ton_price.use']||transport||(manage&&!!permissions['kpi.read']),route:['owner','supervisor','transport_admin'].includes(role),foreman:['owner','supervisor'].includes(role)};
}

/** Explain effective access separately from the directly stored Hub permission. */
export function basePermissionState(code:BaseCode,permissions:Partial<Record<BaseCode,boolean>>,explicit:Partial<Record<BaseCode,boolean>>={}){
  const bases=basesFor('',permissions,explicit);
  const links:Record<BaseCode,keyof FeatureBases>={
    'kpi.read':'read','kpi.manage':'manage','fleet.read':'fleet','transport.workspace.manage':'transport',
    'transport.documents.use':'documents','vehicle_weights.use':'weights','ton_price.use':'tonPrice','workshop.workspace.manage':'workshopOps',
  };
  const effective=bases[links[code]];
  const direct=!!permissions[code];
  // These existing Hub permission checks grant access via broader data permissions.
  const inherited=effective&&!direct
    ? (permissions['kpi.manage']&&code!=='ton_price.use'?'KPI-administration'
      :permissions['transport.workspace.manage']?'Transportadministration'
      :permissions['kpi.manage']?'KPI-administration':null)
    :null;
  // Vehicle weights supports explicit denial of transport-workspace inheritance.
  const canDenyInheritance=code==='vehicle_weights.use'&&!permissions['kpi.manage'];
  return {effective,direct,inherited,canDenyInheritance,individuallySet:Object.hasOwn(explicit,code)};
}
export const featureRequirements:Record<keyof FeatureBases,string>={
  workshopOps:'Verkstad & maskin – arbetsyta',read:'Ekonomi och KPI – läsa',manage:'KPI-administration – ändra',fleet:'Fordonsdata – läsa',
  transport:'Transportadministration',documents:'Transportdokument',weights:'Fordonsvikter',
  tonPrice:'Tonpriskalkyl',waste:'Transportadministration + Transportdokument (eller KPI-administration)',
  route:'Profil: arbetsledare eller transportadministration',foreman:'Profil: arbetsledare',
};

export function featureForRequest(path:string,query:URLSearchParams):FeatureId|undefined {
  if(path==='/kpi/verkstad/arbetsorder/planering')return 'workshop_workspace';
  if(path==='/kpi'){
    const view=query.get('view');
    switch(view){
      case 'overview':return 'overview'; case 'internal':return 'internal'; case 'monthly':return 'monthly';
      case 'import':return 'import';case 'importhistorik':return 'history';case 'review':return 'review';
      case 'transpa':return 'transpa';case 'definitions':return 'guide';case 'accounts':case 'units':return 'control';
      case 'kpi':return query.get('cost_center')==='20'?'recycling':query.get('cost_center')==='30'?'transport_economy':'units';
      default:return view? (query.get('cost_center')==='20'?'recycling':query.get('cost_center')==='30'?'transport_economy':'units') : undefined; // Entry page selects a workspace.
    }
  }
  if(path==="/kpi/transportadministration/avrakningskontroller"||path.startsWith("/kpi/transportadministration/avrakningskontroller/"))return "settlement";
  // The operational project report shares the existing Projects feature; its server also requires KPI management.
  if(path==='/kpi/transportadministration/projektrapport')return 'projects';
  // The mobile stock form and its API use the dedicated Hub issue permission.
  if(path==='/kpi/verkstad/lager/uttag')return undefined;
  // Longest path wins (e.g. workshop work orders before workshop overview).
  const matches=dashboardFeatures.flatMap(f=>[...(f.href.includes('?')?[]:[f.href]),...f.api].map(prefix=>({id:f.id,prefix})));
  return matches.sort((a,b)=>b.prefix.length-a.prefix.length).find(({prefix})=>path===prefix||path.startsWith(prefix+'/'))?.id;
}
export function featureVisible(access:FeatureBases & {deniedFeatures?:readonly string[]},id:FeatureId){
  const feature=dashboardFeatures.find(f=>f.id===id);
  return !!feature&&access[feature.base]&&!access.deniedFeatures?.includes(id);
}


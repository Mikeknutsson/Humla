"use client";
import { KpiDriverCount, type DriverCount } from './kpi-driver-count';

import {requestImport,ImportConnectionError} from "@/lib/kpi/import-request";
import {useKpiInternalSummary} from './use-kpi-internal-summary';
import {InternalYearChange,useInternalYearComparison} from './internal-year-change';
import {KpiOverhead} from './kpi-overhead';
import {KpiBillingBalance} from './kpi-billing-balance';
import {KpiYearComparison} from './kpi-year-comparison';
import type {OverheadKpi} from '@/lib/kpi/overhead';
import {KpiCostCenterFilter} from './kpi-cost-center-filter';
import {WorkshopTimeKpi} from './workshop-time-kpi';

import { KpiCostBreakdown } from "./kpi-cost-breakdown";
import {NextArticleImport} from "./next-article-import";
import type {NextArticlePreview} from "@/lib/kpi/next-article-file";
import {NextInvoiceImport} from './next-invoice-import';
import type {previewNextInvoiceProjects} from '@/lib/kpi/next-invoice-projects';
import {NextProjectImport} from "./next-project-import";
import type {NextProjectPreview} from "@/lib/kpi/next-project-file";
import overviewStyles from './kpi-overview.module.css';
import {DashboardSidebar} from './dashboard-sidebar';
import type {DashboardAccess} from '@/lib/hub/dashboard-navigation';
import {featureForRequest,featureVisible} from '@/lib/hub/dashboard-features';
import {KpiWorkspace,KpiSidebarToggle} from './kpi-workspace';
import workspaceStyles from './kpi-workspace.module.css';
import { KpiMonthPeriod } from "./kpi-month-period";
import {KpiPrint} from './kpi-print';
import {KpiEconomicUnits,type EconomicUnit} from './kpi-economic-units';
import { KpiMonthChart, type MonthlyPoint } from "./kpi-month-chart";
import { monthPeriodQuery,type MonthPeriod } from "@/lib/kpi/period";
import dynamic from "next/dynamic";
const StenaImport = dynamic(() => import("./stena-import").then(m => m.StenaImport));
const ImportReview = dynamic(() => import("./import-review").then(m => m.ImportReview));
const HubReview = dynamic(() => import("./hub-review").then(m => m.HubReview));
const WorkifyNameRules = dynamic(() => import("./workify-name-rules").then(m => m.WorkifyNameRules));
const KpiReviewQueue = dynamic(() => import("./kpi-review-queue").then(m => m.KpiReviewQueue));

import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {InternalTransfers} from './internal-transfers';
const KpiMonthlyReport = dynamic(() => import('./kpi-monthly-report').then(m => m.KpiMonthlyReport));
import {selectionFromQuery} from '@/lib/kpi/selection';
import {analysisHref} from "@/lib/kpi/analysis";
import { useEffect, useMemo, useState } from "react";
import {
  BarChart3, CheckCircle2, ChevronRight, Database, FileSpreadsheet, Fuel,
  Gauge, LayoutDashboard, ListTree, RefreshCw, ShieldCheck, Truck,
  UploadCloud, Users, WalletCards, AlertTriangle,
} from "lucide-react";
import { DATA_KINDS, suggestMapping, type DataKind, type ParsedRow } from "@/lib/kpi/schema";
import { parseVehicleRules, resolveVehicle } from "@/lib/kpi/vehicle-rules";
import type { AccountMapping } from "@/lib/kpi/account-mapping";
import type {TranspaEvidence} from './transpa-evidence';
const TranspaEvidencePanel = dynamic(() => import('./transpa-evidence').then(m => m.TranspaEvidencePanel));
const CompoundUnitBuilder = dynamic(() => import('./compound-unit-builder').then(m => m.CompoundUnitBuilder));
const UnitManager = dynamic(() => import('./unit-manager').then(m => m.UnitManager));
import type {KpiUnit,UnitReport} from '@/lib/kpi/units';

type DriverAttendance={status:string;attendance_percent:number|null;sick_percent:number|null;vab_percent:number|null;vacation_percent:number|null;other_absence_percent:number|null;basis:string};
type InternalSummary={status?:string;material_margin?:{billed:number|null;purchase_cost:number|null;difference:number|null;margin_percent:number|null;rows:number;fallback_rows:number;fallback_billed:number;fallback_purchase:number;bundled_billed:number;details:{source_row:string;date:string;order_number:string|null;article:string|null;billed:number;purchase_cost:number|null;difference:number|null;fallback:boolean;bundled:boolean;evidence:{status?:string;rate?:number;quantity?:number;unit?:string;price_source?:string;note?:string}}[];matched_rows:number;estimated_rows:number;missing_rows:number;missing_billed:number;bundled_rows:number;bundled_material_component:number;basis:string};remaining?:number|null;remaining_percent?:number|null;total_percent:number|null;material_percent:number|null;tipp_deponi_percent:number|null;revenue_basis:number|null;total:number|null;material:number|null;tipp_deponi:number|null;transport:number|null;rows:number;review_rows:number;review_amount:number;review_included?:boolean;pending_rows?:number;pending_amount?:number;basis:string};
export type Dashboard = {
 material_unit_id?:string|null;
 excluded_projects?:Array<{project_id:string;name:string;reason:string}>;
 overhead?:OverheadKpi;
  internal_summary?:InternalSummary;
  driver_attendance?:DriverAttendance;
  invoice_lead_time?: {average_days:number|null;order_days:number;averaged_orders?:number;internal_average_days?:number|null;internal_averaged_orders?:number;zero_order_days?:number;orders:number;invalid_order_days:number};
  material_separation?: {active:boolean;review_rows:number;split_rows:number};
  group_options?:string[];
  economic_units?:EconomicUnit[];
  driver_count?:DriverCount;
  comparison_available?:boolean;
  coverage?:{revenue_months:number[];cost_months:number[]};
  unclassified_summary?: Record<string,number|null>;
  unit_assignment_summary?:{rows:number;revenue:number;cost:number};
  cost_centers?: Array<{code:string;name:string}>;
  cost_center_scope?: string|null;
  classification_valid_from?: string;
  scoped_operational_unavailable?: boolean;
  cost_efficiency?: Record<string, number | null>;
  business_groups?: Array<{key:string;label:string;revenue:number;cost:number;result:number}>;
  personnel_basis?: string;
  metrics: Record<string, number | string>;
  components: Record<string, number | string>;
  vehicles: Array<Record<string, number | string>>;
  drivers: Array<Record<string, number | string>>;
  cost_categories: Record<string, number | string>;
  unmapped_accounts: Array<{ account: string; description?: string | null; row_count: number; amount: number }>;
  quality: Record<string, number | string>;
};

type HiredCapacity = { total_revenue?:number; hired_revenue?:number; hired_share_percent?:number; hired_rows?:number; classification?:string; rows?:Array<{id:string;occurred_on:string;vehicle_registration:string;project_reference?:string|null;description?:string|null;amount:number}> };

type Efficiency = { revenue?:number; own_revenue?:number; hired_revenue?:number; worked_hours?:number; revenue_per_worked_hour?:number|null; ballast_cost?:number; tipping_cost?:number; direct_material_tipping_cost?:number; contribution_after_material_tipping?:number; result_per_worked_hour_after_material_tipping?:number|null; cost_data_available?:boolean };

type DriverProductivity = { total_hours?:number; productive_hours?:number; unclassified_hours?:number; productive_percent?:number; definition?:string; drivers?:Array<{employee_id:string;driver:string;total_hours:number;productive_hours:number;unclassified_hours:number;productive_percent:number}> };

type TranspaVehicleTime = { reported_hours?: number; available_hours?: number; utilization?: number; vehicle_count?: number; capacity_hours_per_day?: number; vehicles?: Array<{vehicle_id:string;vehicle:string;occupied_hours:number;available_hours:number;utilization:number;time_reports:number}> };

type Batch = {
  provenance?: {cost_center?:string;workify_import_result?:{insertedRows:number;duplicateRowsSkipped?:number;ignoredZeroRows?:number;changedRows?:number;status:string;changes?:Array<{row:number;order:string;date:string;amount:number;reason:string}>}};
  error_summary?: Array<{ row?: number; errors?: string[]; message?: string }>;
  column_mapping?: Record<string, string>;
  id: string;
  data_kind: DataKind;
  file_name: string | null;
  status: string;
  row_count: number;
  valid_row_count: number;
  invalid_row_count: number;
  period_start: string | null;
  period_end: string | null;
  created_at: string;
};

type Preview = {
  headers: string[];
  rows: ParsedRow[];
  totalRows: number;
  sheetName?: string;
  pageCount?: number;
  suggestedMapping: Record<string, string>;
  detectedKind: DataKind | null;
};

const currency = new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", maximumFractionDigits: 0 });
const number = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 });

function numeric(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function statusLabel(status: string) {
  if (status === "completed") return "Klar";
  if (status === "needs_review") return "Behöver granskas";
  if (status === "failed") return "Misslyckad";
  return "Bearbetas";
}

export type KpiAppProps = {
  internalDefaultPeriod: {from:string;to:string};
  monthPeriod?: MonthPeriod;
  overviewMonthly: MonthlyPoint[];
  activeFilters: Record<string,string>;
  transpaEvidence: TranspaEvidence | null;
  transpaVehicleTime: TranspaVehicleTime | null;
  efficiency: Efficiency | null;
  hiredCapacity: HiredCapacity | null;
  driverProductivity: DriverProductivity | null;
  hubReviews: Array<{id:string;review_type:string;activity_kind?:string;confidence?:number;proposed_matches?:unknown;payload?:unknown;reason_code?:string}>;
  units: KpiUnit[];
  unitReport: UnitReport;
  dashboard: Dashboard;
  overviewPrevious: Dashboard | null;
  overviewPeriod: {current:{from:string;to:string};previous:{from:string;to:string};label:string};
  batches: Batch[];
  importHistory?: React.ReactNode;
  accountMappings?: AccountMapping[];
  tenantName: string;
  userName: string;
  from: string;
  to: string;
  canManage: boolean;
  navigationAccess: DashboardAccess;
  initialView?: "overview" | "kpi" | "import" | "importhistorik" | "definitions" | "accounts" | "units" | "transpa" | "review" | "internal" | "monthly";
  serverIssues?: string[];
  onPeriodChange?: (query:string)=>Promise<void>;
};

export function KpiApp({ internalDefaultPeriod, monthPeriod, overviewMonthly, activeFilters, dashboard, overviewPrevious, batches, importHistory, units, unitReport, transpaEvidence, transpaVehicleTime, efficiency, hiredCapacity, driverProductivity, hubReviews, tenantName, userName, from, to, canManage, navigationAccess, initialView = "kpi", serverIssues = [], onPeriodChange }: KpiAppProps) {
  const liveQuery=useSearchParams();
  const financialView=initialView==='overview'||initialView==='kpi';
  const view=financialView?(liveQuery.get('view')==='overview'?'overview':'kpi'):initialView;
  function switchFinancialView(event:React.MouseEvent<HTMLAnchorElement>) {
    if(!financialView||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const target=new URL(event.currentTarget.href);
    const feature=featureForRequest(target.pathname,target.searchParams);
    if(feature&&!featureVisible(navigationAccess,feature))return; // Server guard handles denied navigation.
    event.preventDefault();
    window.history.pushState(null,'',event.currentTarget.href);
  }
  const [stenaImport, setStenaImport] = useState(() => liveQuery.get("import_source") === "stena");
  const [stenaFile, setStenaFile] = useState<File | null>(null);
  const [stenaBusy, setStenaBusy] = useState(false);
  const [nextArticleImport, setNextArticleImport] = useState<{file:File;preview:NextArticlePreview}|null>(null);
  const [nextInvoiceImport,setNextInvoiceImport]=useState<{file:File;preview:Awaited<ReturnType<typeof previewNextInvoiceProjects>>}|null>(null);
  const [nextProjectImport,setNextProjectImport]=useState<{file:File;preview:NextProjectPreview}|null>(null);
  const [nextArticleBusy, setNextArticleBusy] = useState(false);
  const [nextImportKind,setNextImportKind]=useState<'next_invoices'|'next_projects'|null>(null);
  const [dataKind, setDataKind] = useState<DataKind>("revenue");
  const [automatic, setAutomatic] = useState(true);
  const [kindConfirmed, setKindConfirmed] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [vehicleRules, setVehicleRules] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [workifyComplete,setWorkifyComplete]=useState(false);
  const [workifySourceDate,setWorkifySourceDate]=useState("");
  const workifyPreview=Boolean(preview&&dataKind==="revenue"&&["Ordernummer","Artikelnummer","Artikeldatum","Summa","Fakturerad"].every(h=>preview.headers.includes(h)));

  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string; reconnect?:boolean } | null>(null);

  useEffect(() => { if(view==='internal')return; localStorage.setItem("humla:kpi:period", JSON.stringify({ from, to })); document.cookie = `humla_kpi_from=${from}; Path=/; Max-Age=31536000; SameSite=Lax`; document.cookie = `humla_kpi_to=${to}; Path=/; Max-Age=31536000; SameSite=Lax`; }, [from, to, view]);
  const scopedOperationsUnavailable = Boolean(dashboard.scoped_operational_unavailable);
  const costCenter = activeFilters.cost_center ?? dashboard.cost_center_scope ?? "";
  const scopeQuery = costCenter ? `&cost_center=${encodeURIComponent(costCenter)}` : "";
  const filterQuery = new URLSearchParams(Object.entries(activeFilters).filter(([k])=>k!=="cost_center")).toString();
  const periodQuery = view==='monthly' ? selectionFromQuery(new URLSearchParams(liveQuery.toString())).toString() : (monthPeriod ? monthPeriodQuery(monthPeriod) : `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)+scopeQuery+(filterQuery?`&${filterQuery}`:"");
  const kpiHref = (nextView?: string) => nextView==='internal' ? `/kpi?view=internal&from=${internalDefaultPeriod.from}&to=${internalDefaultPeriod.to}${scopeQuery}` : `/kpi?${nextView ? `view=${nextView}&` : ""}${periodQuery}`;
  const selectedDate = new Date(`${from}T00:00:00Z`); const selectedFiscalStartYear = selectedDate.getUTCMonth() >= 8 ? selectedDate.getUTCFullYear() : selectedDate.getUTCFullYear() - 1; const fiscalYears = Array.from({ length: 4 }, (_, index) => { const startYear = selectedFiscalStartYear - index; const endYear = startYear + 1; return { label: `${startYear}/${endYear}`, from: `${startYear}-09-01`, to: `${endYear}-08-31` }; });

  const metrics = dashboard.metrics ?? {};
  const rows = numeric(dashboard.quality?.total_rows);
  const revenueChange = metrics.revenue_change_pct == null ? null : numeric(metrics.revenue_change_pct);
  const resultMargin = metrics.margin_pct == null ? null : numeric(metrics.margin_pct);
  const previousMargin = dashboard.comparison_available === false || overviewPrevious?.metrics?.margin_pct == null ? null : numeric(overviewPrevious.metrics.margin_pct);
  const pendingBatches = batches.filter(b=>["processing","failed"].includes(b.status) && (!b.period_start || b.period_start<=to) && (!b.period_end || b.period_end>=from) && (!costCenter || !b.provenance?.cost_center || costCenter.split(',').includes(b.provenance.cost_center)));
  const reviewCount = hubReviews.length;
  const costBreakdown = <KpiCostBreakdown values={dashboard.cost_categories ?? {}} total={metrics.total_cost} query={periodQuery} personnelBasis={dashboard.personnel_basis}/>;
  const workedHours = numeric(dashboard.cost_efficiency?.worked_hours);
  const costCards = [
    ["Total kostnad / arbetad timme","total_cost_per_hour"],
    ["Direkt kostnad / arbetad timme","direct_cost_per_hour"],
    ["Gemensamt / arbetad timme","common_cost_per_hour"],
    ["Overhead / arbetad timme","overhead_cost_per_hour"],
    ["Personalkostnad / arbetad timme","personnel_cost_per_hour"],
    ["Bränsle / arbetad timme","fuel_cost_per_hour"],
    ["Service & Rep / arbetad timme","service_repair_cost_per_hour"],
    ["Fasta kostnader / arbetad timme","fixed_cost_per_hour"],
    ["TB / arbetad timme","contribution_per_hour"],
    ["Resultat / arbetad timme","result_per_hour"],
  ].map(([label,key])=>({label,category:({personnel_cost_per_hour:"personnel",fuel_cost_per_hour:"fuel",service_repair_cost_per_hour:"service_repair",fixed_cost_per_hour:"fixed"} as Record<string,string>)[key],value:dashboard.cost_efficiency?.[key] == null ? "–" : currency.format(numeric(dashboard.cost_efficiency[key]))+"/h",detail:dashboard.cost_efficiency?.[key] == null ? "Inväntar verifierat klassificeringsunderlag" : "Beräknat i Humla Hub"}));
  const vehicleCount = numeric(transpaVehicleTime?.vehicle_count);
  const reportedHours = numeric(transpaVehicleTime?.reported_hours);
  const availableHours = numeric(transpaVehicleTime?.available_hours);
  const utilization = transpaVehicleTime?.utilization ?? metrics.vehicle_utilization;
  const hiredShare = hiredCapacity?.hired_share_percent;
  const attendance=dashboard.driver_attendance;
  const internal=useKpiInternalSummary(dashboard.internal_summary,periodQuery,view==='overview'||view==='kpi');
  const internalComparison=useInternalYearComparison(periodQuery,view==='overview');
  const percentDisplay = (value: unknown) => value == null ? "–" : `${number.format(numeric(value))} %`;
  const missingVehicle = numeric(dashboard.quality?.rows_without_vehicle);
  const missingEmployee = numeric(dashboard.quality?.rows_without_employee);
  const unmappedAccounts = numeric(dashboard.quality?.rows_without_account_mapping);
  const attentionItems = [
    reviewCount > 0 ? {label:"Behöver granskas",value:String(reviewCount),detail:"Öppna granskningsfall",href:kpiHref("review")} : null,
    unmappedAccounts > 0 ? {label:"Konton utan klassificering",value:number.format(unmappedAccounts),detail:"Påverkar kostnadsanalysen",href:kpiHref("accounts")} : null,
    missingVehicle > 0 ? {label:"Rader utan fordon",value:number.format(missingVehicle),detail:"Kan inte fördelas på fordonsnivå",href:kpiHref("kpi")} : null,
    missingEmployee > 0 ? {label:"Tid utan personkoppling",value:number.format(missingEmployee),detail:"Påverkar personaluppföljningen",href:kpiHref("kpi")} : null,
  ].filter(Boolean) as Array<{label:string;value:string;detail:string;href:string}>;
  const financeBasis = <section className="panel finance-basis"><div className="panel-head"><div><span className="section-kicker">Ekonomiskt underlag</span><h2>Intäkter och kostnader</h2></div></div><div className="mini-kpi-grid"><Link prefetch={false} href={analysisHref(periodQuery,{source:"NEXT",kind:"cost"})}><span>Importerade NEXT-kostnader</span><strong>{currency.format(numeric(dashboard.components.next_total_cost))}</strong></Link><Link prefetch={false} href={analysisHref(periodQuery,{source:"Piusi",kind:"cost",category:"fuel"})}><span>Piusi-bränsle</span><strong>{currency.format(numeric(dashboard.components.piusi_fuel_cost))}</strong></Link><Link prefetch={false} href={analysisHref(periodQuery,{source:"TransPA",kind:"cost"})}><span>Beräknad personalkostnad</span><strong>{currency.format(numeric(dashboard.components.transpa_personnel_cost))}</strong></Link><Link prefetch={false} href={analysisHref(periodQuery,{source:"Avskrivningsregister",kind:"cost"})}><span>Avskrivningsregister</span><strong>{currency.format(numeric(dashboard.components.depreciation_cost))}</strong></Link><Link prefetch={false} href={analysisHref(periodQuery,{kind:"cost"})}><span>Total kostnad</span><strong>{currency.format(numeric(metrics.total_cost))}</strong></Link></div><details className="kpi-help"><summary>Om kostnadsunderlaget</summary><p>{dashboard.coverage && (dashboard.coverage.revenue_months.length===0 || dashboard.coverage.cost_months.length===0) && "Workify-intäkter eller NEXT-kostnader saknas i urvalet. Resultatet visar därför ett ofullständigt ekonomiskt underlag. "}Resultatet innehåller bokförda kostnader, Piusi-bränsle och beräknad personalkostnad. Inköp till egen tank på konto 5360 visas som avstämning när Piusi-tankningar används, så att bränslet inte räknas dubbelt. Löneschablonen är inte en verifierad löneexport.</p></details></section>;
  const materialBasis = dashboard.material_separation?.active ? <section className="panel finance-basis"><h2>Material och transport</h2><details className="kpi-help"><summary>Så fördelas material och transport</summary><p>Materialköp som tidigare belastade bilarna samlas på Grusmaterial. För material inklusive transport läggs inköpspriset på materialet och resterande intäkt på transporten. Tipp följer Trading eller sin lagerplats. Totalbeloppen ändras inte av uppdelningen.</p></details>{dashboard.material_separation.review_rows > 0 && <p><strong>{number.format(dashboard.material_separation.review_rows)} rader väntar på inköpsunderlag.</strong> Dessa behåller sin tidigare fördelning. <Link prefetch={false} href={analysisHref(periodQuery,{source:"Workify",kind:"revenue",level:"transaction"})}>Öppna intäktsunderlag</Link></p>}</section> : null;
  const internalHref=(category?:string)=>{const p=new URLSearchParams(periodQuery);p.delete('cost_center');if(costCenter&&!costCenter.includes(','))p.set('to_center',costCenter);if(category)p.set('internal_category',category);return '/kpi?view=internal&'+p.toString()};
  const displayMoney = (value: string|number|null|undefined) =>
    value == null ? "–" : currency.format(numeric(value));
  const previousMoney = (key: string) => {
    const value = overviewPrevious?.metrics?.[key];
    return dashboard.comparison_available === false || value == null
      ? 'Jämförelseunderlag saknas'
      : `Fg. år ${displayMoney(value)}`;
  };
  const financialCards = [
    {label:'Omsättning', value:displayMoney(metrics.revenue),
      detail:dashboard.comparison_available !== false && revenueChange != null
        ? `${revenueChange > 0 ? '+' : ''}${number.format(revenueChange)} % mot fg. år`
        : previousMoney('revenue'),
      href:analysisHref(periodQuery,{kind:'revenue'})},
    {label:'Kostnader', value:displayMoney(metrics.total_cost), detail:previousMoney('total_cost'),
      href:analysisHref(periodQuery,{kind:'cost'})},
    {label:'Resultat', value:displayMoney(metrics.result), detail:previousMoney('result'), href:kpiHref('kpi')},
    {label:'Resultatmarginal', value:percentDisplay(resultMargin),
      detail:previousMargin == null ? 'Jämförelseunderlag saknas' : `Fg. år ${percentDisplay(previousMargin)}`, href:kpiHref('kpi')},
    {label:'Diesel och övrigt bränsle', value:displayMoney(dashboard.cost_categories?.fuel),
      detail:metrics.diesel_share == null ? 'Andel av omsättningen saknas' : `${percentDisplay(metrics.diesel_share)} av omsättningen`,
      href:analysisHref(periodQuery,{category:'fuel',kind:'cost'})},
  ];
  const operatingMetricCards = [
    { label: "Intäkt per lastbil", value: metrics.revenue_per_vehicle==null?"–":currency.format(numeric(metrics.revenue_per_vehicle)), icon: Truck, tone: "blue", detail: "Inhyrda bilar exkluderade" },
    { label: "Omsättning / arbetad timme", value: efficiency?.revenue_per_worked_hour != null ? `${currency.format(numeric(efficiency.revenue_per_worked_hour))}/h` : "–", icon: Gauge, tone: "green", detail: scopedOperationsUnavailable?"Kostnadsställesfördelad arbetstid är inte verifierad":`${currency.format(numeric(efficiency?.own_revenue))} egen omsättning · UE/LASTBIL exkluderad` },
    { label: "Beläggningsgrad fordon", value: scopedOperationsUnavailable?"–":percentDisplay(utilization), icon: Gauge, tone: "purple" },
    { label: "Inhyrd kapacitet", value: scopedOperationsUnavailable?"–":percentDisplay(hiredShare), icon: Truck, tone: "orange", detail: scopedOperationsUnavailable?"Kostnadsställesfördelad kapacitet är inte verifierad":`${currency.format(numeric(hiredCapacity?.hired_revenue))} av ${currency.format(numeric(hiredCapacity?.total_revenue))}` },
    { label: "Dieselkostnad av omsättning", value: metrics.diesel_share==null?"–":`${number.format(numeric(metrics.diesel_share))} %`, icon: Fuel, tone: "orange" },
    { label: "Närvaro chaufförer", value: percentDisplay(attendance?.attendance_percent), icon: Users, tone: "cyan", detail: attendance?.attendance_percent==null?"Inväntar frånvarodata och schematid från TransPA":`Sjuk ${percentDisplay(attendance.sick_percent)} · VAB ${percentDisplay(attendance.vab_percent)} · semester ${percentDisplay(attendance.vacation_percent)}` },
    { label: "Genomsnittlig faktureringstid", value: dashboard.invoice_lead_time?.average_days == null ? "–" : `${number.format(dashboard.invoice_lead_time.average_days)} dagar`, icon: Gauge, tone: "blue", detail: dashboard.invoice_lead_time ? `${dashboard.invoice_lead_time.invalid_order_days>0?"Preliminärt · ":""}${number.format(dashboard.invoice_lead_time.averaged_orders??dashboard.invoice_lead_time.orders)} externa ordrar · avslut → faktura · 0 dagar räknas inte` : "Inväntar fakturadatum" },
    { label: "Faktureringstid · Elleholms Maskin", value: dashboard.invoice_lead_time?.internal_average_days == null ? "–" : `${number.format(dashboard.invoice_lead_time.internal_average_days)} dagar`, icon: Gauge, tone: "purple", detail: dashboard.invoice_lead_time ? `${number.format(dashboard.invoice_lead_time.internal_averaged_orders??0)} interna ordrar · avslut → faktura · 0 dagar räknas inte` : "Inväntar fakturadatum" },
  ];
  const financialMetricCards: typeof operatingMetricCards = [
    { label: "Omsättning", value: currency.format(numeric(metrics.revenue)), icon: WalletCards, tone: "yellow" },
    { label: "Kostnader", value: currency.format(numeric(metrics.total_cost)), icon: WalletCards, tone: "orange" },
    { label: "Marginal", value: metrics.margin_pct == null ? "–" : `${number.format(numeric(metrics.margin_pct))} %`, icon: Gauge, tone: "green" },
    { label: "Resultat", value: currency.format(numeric(metrics.result)), icon: BarChart3, tone: numeric(metrics.result) >= 0 ? "green" : "red" },
  ];

  const selectedDefinition = DATA_KINDS[dataKind];
  const requiredComplete = useMemo(() => selectedDefinition.fields.filter((field) => field.required).every((field) => mapping[field.key]), [mapping, selectedDefinition]);
  const rulePreview = useMemo(() => {
    if (!preview) return { error: null, rows: [] };
    try {
      const rules = parseVehicleRules(vehicleRules, preview.headers);
      return { error: null, rows: preview.rows.slice(0, 12).map((row) => {
        const raw = row[mapping.vehicle_registration] ?? "";
        return { raw, ...resolveVehicle(row, raw, rules) };
      }) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Ogiltiga kopplingar", rows: [] };
    }
  }, [preview, vehicleRules, mapping]);

  function selectFiles(files: File[]) {
    if (busy || stenaBusy || nextArticleBusy || !files.length) return;
    setNextInvoiceImport(null);setNextArticleImport(null);setNextProjectImport(null);
    setStenaImport(false);
    setStenaFile(null);
    setFile(files[0]);
    setPendingFiles(files.slice(1));
    setPreview(null);
    setWorkifyComplete(false);setWorkifySourceDate("");
    setMapping({});
    setVehicleRules("");
    setKindConfirmed(!automatic);
    setMessage(null);
    void analyse(files[0]);
  }

  async function analyse(selectedFile:File|null=file,requestedKind=automatic?'auto':nextImportKind??dataKind) {
    if (!selectedFile) return;
    if (selectedFile.size > 4 * 1024 * 1024) {
      setMessage({ type: "error", text: "Filen överstiger 4 MB. Dela upp filen före uppladdning." });
      return;
    }
    setBusy(true);
    setMessage(null);
    const body = new FormData();
    body.set("file", selectedFile);
    body.set("dataKind", requestedKind);
    try {
      const result = await requestImport("/api/kpi/parse",body,{readOnly:true,timeout:60000});
      setNextInvoiceImport(null);
      if(result.detectedSource==='next_invoices'){
        setNextProjectImport(null);setNextArticleImport(null);setNextInvoiceImport({file:selectedFile,preview:result.invoicePreview});
        setPreview(null);setStenaImport(false);setStenaFile(null);return;
      }
      if(result.detectedSource==='next_projects'){
        setNextArticleImport(null);setNextProjectImport({file:selectedFile,preview:result.projectPreview});setPreview(null);setStenaImport(false);setStenaFile(null);return;
      }
      if(result.detectedSource==='next_articles'){
        setNextProjectImport(null);
        setNextArticleImport({file:selectedFile,preview:result.articlePreview});setPreview(null);setStenaImport(false);setStenaFile(null);return;
      }
      setNextInvoiceImport(null);setNextArticleImport(null);setNextProjectImport(null);
      if(result.detectedSource==='stena'){setStenaFile(selectedFile);setStenaImport(true);setPreview(null);setMessage(null);return;}
      setStenaImport(false);
      setStenaFile(null);
      setPreview(result);
      setMapping(result.suggestedMapping);
      if (result.detectedKind) {
        setDataKind(result.detectedKind);
        setKindConfirmed(true);
      } else {
        setKindConfirmed(false);
        setMessage({ type: "error", text: "Humla kunde inte avgöra datatypen säkert. Välj rätt datatyp för filen; oklara rader stoppar inte övriga rader." });
      }
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Filen kunde inte analyseras.",reconnect:error instanceof ImportConnectionError&&error.reconnect });
    } finally {
      setBusy(false);
    }
  }

  async function importFile() {
    if (!file || !preview || !requiredComplete || !kindConfirmed || rulePreview.error || (workifyPreview&&workifyComplete&&!workifySourceDate)) return;
    setBusy(true);
    setMessage(null);
    const body = new FormData();
    body.set("file", file);
    body.set("dataKind", dataKind);
    body.set("mapping", JSON.stringify({ ...mapping, __vehicle_rules: vehicleRules }));
    if(workifyPreview&&workifyComplete){body.set("workifyComplete","true");body.set("workifySourceDate",workifySourceDate);}
    try {
      const result = await requestImport("/api/kpi/import",body,{timeout:120000});
      const importCounts = typeof result.duplicateRowsSkipped === 'number'
        ? `${result.insertedRows} nya rader sparades · ${result.duplicateRowsSkipped} redan importerade rader hoppades över · ${result.ignoredZeroRows} nollrader ignorerades. ${result.invalidRows} nya rader behöver granskas.`
        : `${result.validRows} giltiga och ${result.invalidRows} rader för granskning sparades.`;
      const revisionCounts=result.revisionMode?` Verifierade order: ${result.verifiedOrders}. Ersatta äldre rader: ${result.retiredRows}. Oförändrade order: ${result.unchangedOrders}. Order för granskning: ${result.heldOrders}.`:"";
      setMessage({ type: "success", text: `${file.name}: ${importCounts}${revisionCounts} ${result.reportSyncWarning??""} ${pendingFiles.length ? "Nästa fil ligger redo för analys." : "Omräkning begärs för alla rapportvyer. Senaste publicerade underlag visas tills den är klar."}` });
      setFile(pendingFiles[0] ?? null);
      setPendingFiles((current) => current.slice(1));
      setPreview(null);
      setWorkifyComplete(false);setWorkifySourceDate("");
      setMapping({});
      setVehicleRules("");
      setKindConfirmed(false);
    } catch (error) {
      setMessage({ type: "error", reconnect:error instanceof ImportConnectionError&&error.reconnect,text: error instanceof Error && error.name === "TimeoutError" ? "Svaret dröjde. Kontrollera Senaste importer innan du försöker igen; servern kan fortfarande ha sparat filen." : error instanceof Error ? error.message : "Importen misslyckades." });
    } finally {
      setBusy(false);
    }
  }

  function chooseKind(next: DataKind) {
    setStenaImport(false);
    setNextInvoiceImport(null);setNextArticleImport(null);setNextProjectImport(null);
    setNextImportKind(null);
    setDataKind(next);
    setAutomatic(false);
    setKindConfirmed(true);
    setMapping(preview ? suggestMapping(preview.headers, next) : {});
    setMessage(null);
  }

  function chooseNextImport(kind:'next_invoices'|'next_projects') {
    setNextImportKind(kind);
    setAutomatic(false);
    setKindConfirmed(false);
    setStenaImport(false);setStenaFile(null);
    setNextInvoiceImport(null);setNextArticleImport(null);setNextProjectImport(null);
    setPreview(null);setMessage(null);
    if(file)void analyse(file,kind);
  }

  return <div className={`kpi-app ${view==='kpi'?workspaceStyles.kpiPage:''}`}><KpiWorkspace>
    <DashboardSidebar access={navigationAccess} userName={userName} tenantName={tenantName} query={periodQuery}
      costCenter={costCenter} view={view} internalHref={kpiHref("internal")} onOverview={switchFinancialView}/>

    <main className="app-main">
      <header className="topbar"><KpiSidebarToggle/><div><span className="breadcrumb">Humla Dashboard / Transport</span><h1>{view === "monthly" ? "Månadsrapport – Transport" : view === "internal" ? "Interna körningar" : view === "overview" ? "Översikt" : view === "kpi" ? "Enhetsuppföljning" : view === "import" ? "Dataimport" : view === "importhistorik" ? "Importhistorik" : view === "review" ? "Granskning & mappning" : view === "accounts" ? "Kontomappning" : view === "units" ? "Enhetsmappning" : view === "transpa" ? "TransPA-underlag" : "KPI-definitioner"}</h1></div>{canManage&&<Link prefetch={false} className="secondary" href={`/kpi/kontrollpanel?${periodQuery}`}><ListTree size={16}/>Kopplingar & inställningar</Link>}{view!=='monthly'&&<div className="topbar-badge"><ShieldCheck size={16}/>Säker KPI-arbetsyta</div>}</header>
      {view==='monthly'&&<div className="content"><KpiMonthlyReport query={periodQuery}/></div>}
      {view==='internal'&&<div className="content"><form className="period-form"><input type="hidden" name="view" value="internal"/><label>Från<input type="date" name="from" defaultValue={from}/></label><label>Till<input type="date" name="to" defaultValue={to}/></label><button>Visa period</button></form><details className="kpi-help"><summary>Om period och urval</summary><p>Urval: {from} – {to}{monthPeriod?` · månader ${monthPeriod.months.join(', ')}`:''}. Fliken visar Entreprenad → Transport och Entreprenad → Sortergården; övriga Dashboard-filter påverkar inte dessa summor.</p></details><InternalTransfers query={periodQuery} canManage={canManage}/></div>}
      {(view === "overview" || view === "kpi") && <div className="content">{monthPeriod ? <KpiMonthPeriod showDateRange={view==="overview"} onReportChange={onPeriodChange} period={monthPeriod} costCenter={costCenter} costCenters={dashboard.cost_centers??[]} groups={dashboard.group_options??[]} unitName={dashboard.economic_units?.find(u=>u.key===activeFilters?.unit)?.label}/> : <form className="period-form"><span>Period {from} – {to}</span><label>Från datum<input type="date" name="from" defaultValue={from} required/></label><label>Till datum<input type="date" name="to" defaultValue={to} required/></label><input type="hidden" name="view" value={view}/><KpiCostCenterFilter value={costCenter} options={dashboard.cost_centers??[]}/><input type="hidden" name="cost_center" value={costCenter}/><button>Visa</button></form>}{costCenter&&<details className="kpi-help"><summary>Om kostnadsställets fördelning</summary><p>Projektregistrets kopplingar gäller från {dashboard.classification_valid_from??"registrerad giltighetsdag"}. Hela belopp följer daterade kopplingar. Osäkra kostnadsställen ligger under Ej klassificerat. Importer, granskning och administration gäller hela arbetsytan.</p></details>}{numeric(dashboard.unclassified_summary?.rows)>0&&<details className="kpi-help kpi-help-warning"><summary>Ej klassificerade kostnadsställen ({numeric(dashboard.unclassified_summary?.rows)})</summary><p><Link prefetch={false} href={`/kpi/analys?${periodQuery.replace(/&cost_center=[^&]*/,"")}&cost_center=unclassified`}>Ej klassificerat kostnadsställe: {currency.format(numeric(dashboard.unclassified_summary?.revenue))} intäkter · {currency.format(numeric(dashboard.unclassified_summary?.cost))} kostnader</Link>. Dessa belopp ingår i Alla kostnadsställen och inväntar säker fördelning.</p></details>}{scopedOperationsUnavailable&&<details className="kpi-help"><summary>Timnyckeltal saknar underlag</summary><p>Beläggning, kapacitet och timnyckeltal per kostnadsställe inväntar verifierad fördelning. Finansiella belopp är beräknade i Hubben.</p></details>}</div>}
      {(view==='overview'||view==='kpi')&&costCenter==='40'&&<div className="content"><WorkshopTimeKpi query={periodQuery}/></div>}
      {costCenter&&view!=="overview"&&view!=="kpi"&&view!=="monthly"&&<div className="content"></div>}
      {serverIssues.length > 0 && <div className="content"><details className="kpi-help kpi-help-warning"><summary><AlertTriangle size={15}/> En del data kunde inte hämtas ({serverIssues.length})</summary><p>{serverIssues.join(" · ")}</p></details></div>}
      {(view==='overview'||view==='kpi')&&numeric(dashboard.unit_assignment_summary?.rows)>0&&<div className="content"><section className="panel" style={{borderLeft:'4px solid #e1ad27'}} aria-label="Ekonomisk enhetskoppling saknas"><details className="kpi-help kpi-help-warning"><summary>Enhetskopplingar behöver kompletteras ({numeric(dashboard.unit_assignment_summary?.rows)} rader)</summary><p>{numeric(dashboard.unit_assignment_summary?.rows)} rader i detta urval saknar ekonomisk enhet: <strong>{currency.format(numeric(dashboard.unit_assignment_summary?.revenue))} intäkter</strong> och <strong>{currency.format(numeric(dashboard.unit_assignment_summary?.cost))} kostnader</strong>.</p>{canManage&&<Link prefetch={false} className="secondary" href={`/kpi/kontrollpanel?section=matching&${periodQuery}`}>Öppna arbetskön för mappning</Link>}</details></section></div>}
      {(view==='overview'||view==='kpi')&&<div className="content dashboard-report-actions no-print"><KpiPrint/><a className="secondary" href={`/api/kpi/export?${periodQuery}&level=${view==='kpi'?'unit':'group'}&grain=month&format=xlsx`}>Exportera Excel</a><a className="secondary" href={`/api/kpi/export?${periodQuery}&level=${view==='kpi'?'unit':'group'}&grain=month&format=pdf`}>Exportera PDF</a></div>}

      {(view === "overview" || view === "kpi") && pendingBatches.length>0 && <div className="content"><section className="panel"><h2>Underlag som ännu inte är klart</h2><details className="kpi-help"><summary>Visa ofärdiga importer ({pendingBatches.length})</summary><p>Rapporten visar de rader som finns i Hubben. Följande importer är inte färdigställda:</p><ul>{pendingBatches.map(b=><li key={b.id}><Link prefetch={false} href={kpiHref("import")}>{b.file_name ?? "API-leverans"}</Link> · {statusLabel(b.status)} · {number.format(b.valid_row_count)} av {number.format(b.row_count)} giltiga rader</li>)}</ul></details></section></div>}
      {view === "review" && <div className="content"><WorkifyNameRules canManage={canManage}/><KpiReviewQueue key={`${from}-${to}`} from={from} to={to} canManage={canManage}/><HubReview initial={hubReviews as never[]}/></div>}
      {view==='kpi'&&<div className="content"><KpiYearComparison key={periodQuery} query={periodQuery}/></div>}
      {view === "overview" && <div className={`content ${overviewStyles.overview}`}>
        <section className={`overview-pulse ${overviewStyles.financialCards}`} aria-label="Ekonomi i valt urval">
          {financialCards.map(({label,value,detail,href})=><Link key={label} prefetch={false} href={href}>
            <span>{label}</span><strong>{value}</strong><small>{detail}</small>
          </Link>)}
        </section>
        <nav className={overviewStyles.shortcuts} aria-label="Genvägar från översikten">
          {featureVisible(navigationAccess,"units")&&<Link className="secondary" prefetch={false} href={kpiHref("kpi")} onClick={switchFinancialView}>Enhetsuppföljning <ChevronRight size={15}/></Link>}
          <a className="secondary" href="#faktureringsbalans">Faktureringsbalans <ChevronRight size={15}/></a>
          {featureVisible(navigationAccess,"monthly")&&<Link className="secondary" prefetch={false} href={`/kpi/manadsrapport?${periodQuery}`}>Månadsrapport <ChevronRight size={15}/></Link>}
          {featureVisible(navigationAccess,"review")&&<Link className="secondary" prefetch={false} href={kpiHref("review")}>Granskning <ChevronRight size={15}/></Link>}
        </nav>
        <KpiMonthChart points={overviewMonthly} query={periodQuery}/>
        <div id="faktureringsbalans" className={overviewStyles.anchor}><KpiBillingBalance key={periodQuery} query={periodQuery} costCenters={dashboard.cost_centers??[]}/></div>
        <details className="panel"><summary>Jämför med föregående år</summary>
          <KpiYearComparison key={periodQuery} query={periodQuery}/>
        </details>
        <details className="panel"><summary>Interna intäkter och materialmarginal</summary>
        <section className="panel"><div className="panel-head"><div><span className="section-kicker">Interna projekt · Elleholms Maskin AB</span><h2>Fakturerade interna intäkter</h2></div></div><section className="metrics-grid">{[{label:'Internt · totalt',value:internal?.total,share:internal?.total_percent,category:undefined},{label:'Internt · grusmaterial',value:internal?.material,share:internal?.material_percent,category:'material'},{label:'Internt · deponi / tippavgifter',value:internal?.tipp_deponi,share:internal?.tipp_deponi_percent,category:'tipp_deponi'}].map(({label,value,share,category})=><Link prefetch={false} className="metric-card overview-card" href={internalHref(category)} key={label}><div className="metric-icon yellow"><Truck size={20}/></div><span>{label}</span><strong>{value==null?'–':currency.format(value)}</strong><small>{percentDisplay(share)} av KPI-omsättningen i valt urval</small><InternalYearChange comparison={internalComparison} metric={category??'total'}/></Link>)}<div className="metric-card overview-card"><div className="metric-icon yellow"><Truck size={20}/></div><span>Internt · mellanskillnad material</span><strong>{internal?.material_margin?.difference==null?'–':currency.format(internal.material_margin.difference)}</strong><small>{percentDisplay(internal?.material_margin?.margin_percent)} av fakturerat internpris</small><InternalYearChange comparison={internalComparison} metric="material_margin.difference"/><small>Preliminärt · prisunderlag</small><small>Fakturerat internpris: {internal?.material_margin?.billed==null?'–':currency.format(internal.material_margin.billed)}</small><small>Beräknat inköp: {internal?.material_margin?.purchase_cost==null?'–':currency.format(internal.material_margin.purchase_cost)}</small></div></section><details className="kpi-help"><summary>Om internpris och beräknat inköp</summary><p>{internal?.material_margin?.basis??'Inväntar jämförelse av internpris och inköp.'}</p>{internal?.material_margin&&<><p>{internal.material_margin.rows} av {internal.material_margin.rows} materialrader ingår. {internal.material_margin.estimated_rows} rader har uppskattat eller preliminärt prisunderlag, varav {internal.material_margin.fallback_rows} rader om {currency.format(internal.material_margin.fallback_billed)} har kompletterats med överslag.</p>{!!internal.material_margin.missing_rows&&<p>Inköpskostnaden kan ännu inte beräknas för {internal.material_margin.missing_rows} rader om {currency.format(internal.material_margin.missing_billed)}. Alla internintäkter är med; total mellanskillnad visas när kostnadsunderlaget är komplett.</p>}{!!internal.material_margin.bundled_rows&&<p>{internal.material_margin.bundled_rows} rader faktureras inklusive transport ({currency.format(internal.material_margin.bundled_billed)}). Deras mellanskillnad innehåller även transport och är inte ren materialmarginal.</p>}<details><summary>Visa internpris, inköp och prisunderlag per rad</summary><div className="monthly-scroll" role="region" aria-label="Internmaterial – internpris och inköpsunderlag" tabIndex={0}><table><thead><tr><th>Datum / order</th><th>Artikel</th><th>Internpris</th><th>Beräknat inköp</th><th>Mellanskillnad</th><th>Prisunderlag</th></tr></thead><tbody>{internal.material_margin.details?.map(row=><tr key={row.source_row}><td><Link prefetch={false} href={analysisHref(periodQuery,{kind:'revenue',category:'material',date_from:row.date,date_to:row.date,level:'transaction'})}>{row.date} · {row.order_number??'–'}</Link></td><td>{row.article??'Material'}{row.bundled?' · inkl. transport':''}</td><td>{currency.format(row.billed)}</td><td>{row.purchase_cost==null?'Underlag saknas':currency.format(row.purchase_cost)}</td><td>{row.difference==null?'–':currency.format(row.difference)}</td><td>{row.fallback?'Överslag · ':row.evidence?.status==='receipt_price_list'?'Prislista / kvitto · ':'Preliminärt · '}{row.evidence?.price_source??'Underlag saknas'}<details><summary>Prisdetaljer</summary><p>{row.evidence?.rate??'–'} kr/{row.evidence?.unit??'enhet'} · {row.evidence?.quantity??'–'} {row.evidence?.unit??''}</p><p>{row.evidence?.note??'Inga ytterligare prisuppgifter.'}</p></details></td></tr>)}</tbody></table></div></details></>}</details><details className="kpi-help"><summary>Om interna intäkter och fakturering</summary><p>{internal?.basis??'Inväntar internt underlag från Hubben.'}</p>{!!internal?.pending_rows&&<p><strong>Ännu inte fakturerat:</strong> {currency.format(internal.pending_amount??0)} på {internal.pending_rows} interna rader i publicerat underlag. Visas separat och ingår inte i kortens fakturerade belopp.</p>}{!!internal?.review_rows&&<p>{internal.review_rows} fakturerade interna rader om {currency.format(internal.review_amount)} ingår i totalen men behöver kompletterad klassificering. <Link prefetch={false} href={internalHref()}>Öppna bokföringskontrollen</Link></p>}<p><Link prefetch={false} href={internalHref()}>Interna överföringar och bokföringskontroll →</Link></p></details></section>
        </details>
        <details className="panel"><summary>Kostnadsfördelning och ekonomiskt underlag</summary>
        <KpiOverhead key={periodQuery} data={dashboard.overhead} query={periodQuery} canManage={canManage}/>
        {costBreakdown}
        {financeBasis}
        {materialBasis}
        </details>
        <details className="panel"><summary>Drift, personal och övriga nyckeltal</summary>
        <section className="metrics-grid">{operatingMetricCards.filter(card=>card.label!=="Dieselkostnad av omsättning").map(({label,value,icon:Icon,tone,detail})=><Link prefetch={false} className="metric-card overview-card" href={label==="Närvaro chaufförer"?(scopedOperationsUnavailable?analysisHref(periodQuery,{category:"personnel",kind:"cost"}):"#narvaro"):label==="Genomsnittlig faktureringstid"?`/kpi/fakturering?${periodQuery}&invoice_customer=external`:label==="Faktureringstid · Elleholms Maskin"?`/kpi/fakturering?${periodQuery}&invoice_customer=internal`:analysisHref(periodQuery,label==="Kostnader"?{kind:"cost"}:label==="Omsättning"?{kind:"revenue"}:{})} key={label}><div className={`metric-icon ${tone}`}><Icon size={20}/></div><span>{label}</span><strong>{value}</strong><small>{detail??"Beräknat i Humla Hub"}</small></Link>)}</section>
        {!scopedOperationsUnavailable&&<section className="overview-operations"><div className="panel"><div className="panel-head"><div><span className="section-kicker">Drift & fordon</span><h2>Kapacitet och nyttjande</h2></div></div><div className="mini-kpi-grid"><Link prefetch={false} href={kpiHref("kpi")} onClick={switchFinancialView}><span>Beläggningsgrad</span><strong>{percentDisplay(utilization)}</strong><small>{number.format(reportedHours)} av {number.format(availableHours)} h</small></Link><Link prefetch={false} href={kpiHref("kpi")} onClick={switchFinancialView}><span>Fordon i underlaget</span><strong>{number.format(vehicleCount)}</strong><small>Fordon med TransPA-tid</small></Link><Link prefetch={false} href={kpiHref("kpi")} onClick={switchFinancialView}><span>Inhyrd kapacitet</span><strong>{percentDisplay(hiredShare)}</strong><small>{currency.format(numeric(hiredCapacity?.hired_revenue))} omsättning</small></Link><Link prefetch={false} href={kpiHref("kpi")} onClick={switchFinancialView}><span>Intäkt / lastbil</span><strong>{metrics.revenue_per_vehicle == null ? "–" : currency.format(numeric(metrics.revenue_per_vehicle))}</strong><small>Inhyrda bilar exkluderade</small></Link></div></div><div className="panel" id="narvaro"><div className="panel-head"><div><span className="section-kicker">Personal</span><h2>Närvaro och frånvaro</h2></div><Users size={20}/></div><div className="mini-kpi-grid">{[{label:'Närvaro',value:attendance?.attendance_percent},{label:'Sjukfrånvaro',value:attendance?.sick_percent},{label:'VAB',value:attendance?.vab_percent},{label:'Semester',value:attendance?.vacation_percent},{label:'Övrig frånvaro',value:attendance?.other_absence_percent}].map(({label,value})=><div key={label}><span>{label}</span><strong>{percentDisplay(value)}</strong></div>)}</div><details className="kpi-help"><summary>Om frånvarounderlaget</summary><p>{attendance?.basis??'Inväntar frånvarodata och verifierad schematid från TransPA.'}</p></details></div></section>}
        <section className="panel cost-efficiency-panel"><div className="panel-head"><div><span className="section-kicker">Kostnad & effektivitet</span><h2>Kostnad per arbetad timme</h2></div><small>{workedHours>0?`${number.format(workedHours)} arbetade timmar i underlaget`:"Inväntar TransPA-tid"}</small></div><div className="cost-kpi-grid">{costCards.map((item)=><Link prefetch={false} href={analysisHref(periodQuery,{kind:"cost",category:item.category??null})} className="cost-kpi" key={item.label}><span>{item.label}</span><strong>{item.value}</strong><small>{item.detail}</small></Link>)}</div></section>
        </details>
        <details className="panel"><summary>Datakvalitet och avvikelser{attentionItems.length>0&&` (${attentionItems.length})`}</summary>
        <section className="panel attention-panel"><div className="panel-head"><div><span className="section-kicker">Uppmärksamhet</span><h2>Datapunkter som kräver åtgärd</h2></div><strong>{attentionItems.length || "Inga"}</strong></div>{attentionItems.length ? <div className="attention-grid">{attentionItems.map((item)=><Link prefetch={false} href={item.href} key={item.label}><span>{item.label}</span><strong>{item.value}</strong><small>{item.detail}</small></Link>)}</div> : <p className="attention-empty">Inga identifierade datakvalitetsavvikelser i vald period.</p>}</section>
        <article className="panel"><div className="panel-head"><div><h2>Datakvalitet</h2></div></div><details className="kpi-help"><summary>Om datakvalitet och fordonskoppling</summary><p>{numeric(dashboard.quality.valid_rows)} giltiga rader · {numeric(dashboard.quality.rows_without_vehicle)} utan fordonskoppling · {numeric(dashboard.quality.rows_without_employee)} utan chaufförskoppling.</p></details><Link prefetch={false} className="quality-link" href={kpiHref("review")}>Öppna granskning <ChevronRight size={14}/></Link></article>
        </details>
      </div>}
      {view === "kpi" && <div className="content">
        {!monthPeriod&&<section className="period-bar"><div><span className="section-kicker">Rapportperiod</span><strong>{from} – {to}</strong><div className="period-shortcuts">{fiscalYears.map((year) => <Link prefetch={false} key={year.label} className={from === year.from && to === year.to ? "active" : ""} href={`/kpi?${view === "kpi" ? "view=kpi&" : ""}from=${year.from}&to=${year.to}${scopeQuery}`}>{year.label}</Link>)}</div></div><form className="period-form"><input type="hidden" name="cost_center" value={costCenter}/>{view === "kpi" && <input type="hidden" name="view" value="kpi"/>}<label>Från<input type="date" name="from" defaultValue={from}/></label><label>Till<input type="date" name="to" defaultValue={to}/></label><button type="submit"><RefreshCw size={15}/>Uppdatera</button></form></section>}

        <section className="analysis-totals panel" aria-label="Ekonomisk sammanfattning"><Link prefetch={false} href={analysisHref(periodQuery,{kind:'revenue'})}>Omsättning<strong>{currency.format(numeric(metrics.revenue))}</strong></Link><Link prefetch={false} href={analysisHref(periodQuery,{kind:'cost'})}>Kostnad<strong>{currency.format(numeric(metrics.total_cost))}</strong></Link><div>Marginal<strong>{currency.format(numeric(metrics.result))}</strong></div><div>Marginal %<strong>{percentDisplay(metrics.margin_pct==null?resultMargin:Number(metrics.margin_pct))}</strong></div></section>


        {rows === 0 ? <section className="empty-state"><div className="empty-icon"><FileSpreadsheet size={28}/></div><div><span className="section-kicker">Redo för skarp data</span><h2>Importera första underlaget</h2><p>Dashboarden innehåller ingen demodata. Ladda upp Excel eller PDF för att börja beräkna transportavdelningens nyckeltal.</p></div>{canManage && <Link prefetch={false} className="primary" href={kpiHref("import")}>Öppna dataimport <ChevronRight size={17}/></Link>}</section> : <section className={`detail-grid ${workspaceStyles.wideTable}`}>
          {dashboard.economic_units?<KpiEconomicUnits groups={dashboard.group_options??[]} units={dashboard.economic_units} query={periodQuery} totals={{revenue:numeric(metrics.revenue),cost:numeric(metrics.total_cost),result:numeric(metrics.result)}} canManage={canManage}/>:(<article className="panel"><div className="panel-head"><div><span className="section-kicker">Fordon</span><h2>Intäkt och kostnad per fordon</h2></div><Truck size={20}/></div><div className="table-wrap"><table><thead><tr><th>Fordon</th><th>Omsättning</th><th>Omsättning / h</th><th>Personalkostnad</th><th>Kostnad</th><th>Bränsle</th><th>Resultat</th><th>Beläggning</th></tr></thead><tbody>{dashboard.vehicles.map((vehicle) => <tr key={String(vehicle.vehicle)}><td><Link prefetch={false} href={`/kpi/analys?${periodQuery}&vehicle=${encodeURIComponent(vehicle.vehicle === "Ej fördelat" ? "unassigned" : String(vehicle.vehicle))}&level=project`}><strong>{String(vehicle.vehicle)}</strong></Link><small>{vehicle.occupied_hours==null?"Tid ej verifierad för kostnadsstället":`${number.format(numeric(vehicle.occupied_hours))} h TransPA + NEXT`}</small></td><td>{currency.format(numeric(vehicle.revenue))}</td><td>{vehicle.revenue_per_hour == null ? "–" : `${currency.format(numeric(vehicle.revenue_per_hour))}/h`}</td><td><Link prefetch={false} href={analysisHref(periodQuery,{vehicle:vehicle.vehicle==="Ej fördelat"?"unassigned":String(vehicle.vehicle),category:"personnel",kind:"cost"})}>{currency.format(numeric(vehicle.personnel_cost))}</Link></td><td><Link prefetch={false} href={analysisHref(periodQuery,{vehicle:vehicle.vehicle==="Ej fördelat"?"unassigned":String(vehicle.vehicle),category:null,kind:"cost"})}>{currency.format(numeric(vehicle.cost))}</Link></td><td><Link prefetch={false} href={analysisHref(periodQuery,{vehicle:vehicle.vehicle==="Ej fördelat"?"unassigned":String(vehicle.vehicle),category:"fuel",kind:"cost"})}>{currency.format(numeric(vehicle.fuel_cost))}</Link></td><td><strong>{currency.format(numeric(vehicle.result))}</strong></td><td>{vehicle.utilization == null ? "–" : `${percentDisplay(vehicle.utilization)}`}</td></tr>)}</tbody><tfoot><tr><th>Totalt inklusive Ej fördelat</th><td>{currency.format(numeric(metrics.revenue))}</td><td>–</td><td>–</td><td>{currency.format(numeric(metrics.total_cost))}</td><td>–</td><td><strong>{currency.format(numeric(metrics.result))}</strong></td><td>–</td></tr></tfoot></table></div></article>)}
        </section>}


        <KpiOverhead key={periodQuery} data={dashboard.overhead} query={periodQuery} canManage={canManage}/>
        <details className="panel"><summary>Övriga nyckeltal och ekonomiskt underlag</summary><KpiDriverCount data={dashboard.driver_count}/><section className="metrics-grid">{[...financialMetricCards,...operatingMetricCards].map(({ label, value, icon: Icon, tone, detail }) => <Link prefetch={false} className="metric-card" href={label==="Närvaro chaufförer"?`/kpi?${periodQuery}#narvaro`:label==="Genomsnittlig faktureringstid"?`/kpi/fakturering?${periodQuery}&invoice_customer=external`:label==="Faktureringstid · Elleholms Maskin"?`/kpi/fakturering?${periodQuery}&invoice_customer=internal`:analysisHref(periodQuery,label==="Kostnader"?{kind:"cost"}:label==="Omsättning"?{kind:"revenue"}:{})} key={label}><div className={`metric-icon ${tone}`}><Icon size={20}/></div><span>{label}</span><strong>{value}</strong><small>{detail ? detail : label === "Beläggningsgrad fordon" && transpaVehicleTime?.reported_hours ? `${number.format(numeric(transpaVehicleTime.reported_hours))} / ${number.format(numeric(transpaVehicleTime.available_hours))} h · TransPA + NEXT` : rows ? "Beräknat från importerade underlag" : "Inväntar verifierat underlag"}</small></Link>)}</section>{costBreakdown}{financeBasis}{materialBasis}</details>
        <details className="panel"><summary>Verksamhetsgrupper och importhistorik</summary><section className="panel"><h2>Verksamhetsgrupper</h2><div className="table-wrap"><table><thead><tr><th>Grupp</th><th>Omsättning</th><th>Kostnad</th><th>Resultat</th></tr></thead><tbody>{dashboard.business_groups?.map(g=><tr key={g.key}><td><Link prefetch={false} href={`/kpi/analys?${periodQuery}&group=${encodeURIComponent(g.key)}&level=unit`}>{g.label}</Link></td><td>{currency.format(g.revenue)}</td><td><Link prefetch={false} href={analysisHref(periodQuery,{group:g.key,unit:null,vehicle:null,project:null,kind:"cost"})}>{currency.format(g.cost)}</Link></td><td>{currency.format(g.result)}</td></tr>)}</tbody></table></div></section>
        <section className="panel imports-panel"><div className="panel-head"><div><span className="section-kicker">Spårbarhet</span><h2>Senaste importer</h2></div>{canManage && <Link prefetch={false} className="secondary" href={kpiHref("import")}><UploadCloud size={16}/>Ny import</Link>}</div>{batches.length ? <div className="table-wrap"><table><thead><tr><th>Fil</th><th>Datatyp</th><th>Period</th><th>Rader</th><th>Status</th></tr></thead><tbody>{batches.map((batch) => <tr key={batch.id}><td><strong>{batch.file_name ?? "API-leverans"}</strong><small>{new Date(batch.created_at).toLocaleString("sv-SE")}</small></td><td>{DATA_KINDS[batch.data_kind]?.label ?? batch.data_kind}</td><td>{batch.period_start ?? "–"} – {batch.period_end ?? "–"}</td><td>{batch.valid_row_count}/{batch.row_count}{batch.provenance?.workify_import_result&&<small>{batch.provenance.workify_import_result.insertedRows} nya · {batch.provenance.workify_import_result.duplicateRowsSkipped??0} redan kända · {batch.provenance.workify_import_result.changedRows??0} ändrade</small>}</td><td><span className={`status-pill ${batch.status}`}>{statusLabel(batch.status)}</span>{batch.provenance?.workify_import_result?.status==='blocked_changes'?<details><summary>Visa stoppade ändringar</summary><p>Ingen del av filen har lagts till. Kontrollera dessa källrader innan återimport.</p><ul>{batch.provenance.workify_import_result.changes?.map(c=><li key={c.row}>Rad {c.row} · order {c.order} · {c.date} · {currency.format(c.amount)} · {c.reason}</li>)}</ul></details>:["completed", "needs_review"].includes(batch.status)&&<ImportReview batchId={batch.id} canManage={canManage}/>}</td></tr>)}</tbody></table></div> : <p className="muted-line">Inga importer är genomförda ännu.</p>}</section>
      </details></div>}

      {view === "import" && <div className="content import-layout">
        {!canManage ? <section className="empty-state"><AlertTriangle size={28}/><div><h2>Du saknar importbehörighet</h2><p>Behörigheten <code>kpi.manage</code> krävs för att lägga in underlag.</p></div></section> : <>
          <Link prefetch={false} className="secondary" href="/kpi?view=importhistorik">Visa importhistorik</Link>
          <section className="panel" id="next-fakturaunderlag"><h2>Släpp filen här</h2><details className="kpi-help"><summary>Så fungerar filimporten</summary><p>Humla läser filen och försöker känna igen Workify, NEXT, Stena och övriga underlag. Du kontrollerar resultatet innan något sparas.</p></details><label className={`dropzone ${file ? "has-file" : ""}`} onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();if(!busy&&!stenaBusy&&!nextArticleBusy)selectFiles(Array.from(event.dataTransfer.files));}}><input type="file" multiple disabled={busy||stenaBusy||nextArticleBusy} accept=".pdf,.xlsx,.xls,.csv" onChange={event=>{const selected=Array.from(event.currentTarget.files??[]);event.currentTarget.value="";selectFiles(selected);}}/><UploadCloud size={30}/><strong>{busy?'Läser filen…':file?file.name:'Dra in filer eller klicka för att välja'}</strong><span>PDF · Excel · CSV. Max 4 MB per fil, Stena max 3 MB.</span></label>{pendingFiles.length>0&&<p>{pendingFiles.length} filer väntar. Filerna granskas och sparas en i taget. <button className="secondary" disabled={busy||stenaBusy||nextArticleBusy} onClick={()=>selectFiles(pendingFiles)}>Hoppa till nästa fil</button></p>}</section>
          <details className="panel" open={Boolean(file&&!busy&&!stenaImport&&!nextArticleImport&&!nextProjectImport&&!nextInvoiceImport&&!kindConfirmed)}><summary>Ändra underlagstyp / fler importinställningar</summary><p>Vanligtvis känner Humla igen filen automatiskt. Välj manuellt om identifieringen är osäker.</p><label><input type="checkbox" checked={automatic} disabled={busy||stenaBusy||nextArticleBusy} onChange={event=>{setAutomatic(event.target.checked);setKindConfirmed(!event.target.checked&&!nextImportKind);if(event.target.checked)setNextImportKind(null);}}/> Identifiera underlag automatiskt</label>
          <p><label>Underlagstyp <select value={nextInvoiceImport?'next_invoices':nextProjectImport?'next_projects':nextArticleImport?'next_articles':stenaImport?'stena':nextImportKind??dataKind} disabled={busy||stenaBusy||nextArticleBusy} onChange={event=>{if(event.target.value==='next_invoices'||event.target.value==='next_projects'){chooseNextImport(event.target.value);}else if(event.target.value==='stena'){setNextImportKind(null);setNextInvoiceImport(null);setNextArticleImport(null);setNextProjectImport(null);setStenaFile(file);setStenaImport(true);}else if(event.target.value!=='next_articles')chooseKind(event.target.value as DataKind);}}><optgroup label="Ekonomi"><option value="next_invoices">Fakturaunderlag – NeXT</option><option value="revenue">Intäkter – Workify</option><option value="next_revenue">Intäkter – NeXT</option><option value="cost">Kostnader – NEXT</option><option value="stena">Stena – historik och avräkningar</option></optgroup><optgroup label="Kompletterande underlag"><option value="next_projects">Projektöversikt – NeXT</option>{nextArticleImport&&<option value="next_articles">Artiklar – NeXT</option>}{(['fuel','vehicle_activity','driver_time','next_historical_time'] as DataKind[]).map(key=><option key={key} value={key}>{DATA_KINDS[key].label}</option>)}</optgroup></select></label></p>
          </details>
          {nextInvoiceImport ? <NextInvoiceImport key={`${nextInvoiceImport.file.name}:${nextInvoiceImport.file.lastModified}:${nextInvoiceImport.file.size}`} initial={nextInvoiceImport} onBusyChange={setNextArticleBusy}/>
           : nextProjectImport ? <NextProjectImport key={`${nextProjectImport.file.name}:${nextProjectImport.file.lastModified}:${nextProjectImport.file.size}`} initial={nextProjectImport} onBusyChange={setNextArticleBusy}/>
           : nextArticleImport ? <NextArticleImport key={`${nextArticleImport.file.name}:${nextArticleImport.file.lastModified}:${nextArticleImport.file.size}`} initial={nextArticleImport} onBusyChange={setNextArticleBusy}/>
          : stenaImport ? <StenaImport key={stenaFile?`${stenaFile.name}:${stenaFile.lastModified}:${stenaFile.size}`:"manual"} initialFile={stenaFile??undefined} onBusyChange={setStenaBusy}/> : <>
          {file&&<section className="panel"><h2>{preview?`Identifierat: ${selectedDefinition.label}`:'Kontrollera underlagstyp'}</h2><p>{file.name}{preview?` · ${preview.totalRows} rader`:''}</p><button className="secondary" disabled={busy} onClick={()=>void analyse()}>Läs om filen</button></section>}
          {preview && dataKind === "next_revenue" && <details className="kpi-help kpi-help-warning"><summary>Om dubbletter mellan NeXT och Workify</summary><p>NeXT-rader som redan importerats hoppas över. Workify och NeXT har separata fakturareferenser. Överförda intäkter behöver stämmas av mellan systemen innan bolagstotalen verifieras.</p></details>}
          {preview && dataKind !== "next_revenue" && <section className="panel"><h2>Fordonskopplingar för denna import</h2><p>Koppla enhetsnummer eller projektnummer till regnummer. En regel per rad: <code>Kolumnnamn;exakt värde;regnummer</code>. Reglerna gäller endast denna import och sparas med dess underlag. Projekt som avser flera fordon ska inte kopplas till ett enda fordon.</p><textarea disabled={busy} aria-label="Fordonskopplingar" rows={6} style={{ width: "100%", fontFamily: "monospace" }} value={vehicleRules} onChange={(event) => setVehicleRules(event.target.value)} placeholder="Använd ett kolumnnamn från filen;enhetsnummer;regnummer"/><p>Kontrollerade svenska regnummer stöds. Andra beteckningar kräver granskning. Detta verifierar inte permanent Humla Object ID.</p>{batches.some((batch) => batch.column_mapping?.__vehicle_rules) && <label>Återanvänd från tidigare import <select defaultValue="" onChange={(event) => { const previous = batches.find((batch) => batch.id === event.target.value); if (previous) setVehicleRules(previous.column_mapping?.__vehicle_rules ?? ""); }}><option value="">Välj underlag och kontrollera giltigheten</option>{batches.filter((batch) => batch.column_mapping?.__vehicle_rules).map((batch) => <option key={batch.id} value={batch.id}>{batch.file_name}</option>)}</select></label>}{rulePreview.error && <p role="alert">{rulePreview.error}</p>}<div className="table-wrap"><table><thead><tr><th>Fordonsvärde i fil</th><th>Regnummer efter koppling</th><th>Kontroll (första 12 rader)</th></tr></thead><tbody>{rulePreview.rows.map((row, index) => <tr key={index}><td>{row.raw || "–"}</td><td>{row.registration || "Ej kopplad"}</td><td>{row.error ?? (row.registration ? "Entydig koppling" : "Ingen fordonsuppgift")}</td></tr>)}</tbody></table></div></section>}
          {workifyPreview&&<section className="panel"><h2>Workify – verifierad orderversion</h2><p>Välj komplett revision bara när filen innehåller samtliga artikelrader för varje inkluderad order. En äldre fil får inte ersätta nyare källdata.</p><label><input type="checkbox" checked={workifyComplete} disabled={busy} onChange={e=>setWorkifyComplete(e.target.checked)}/> Jag har verifierat att detta är ett komplett orderuttag från Workify</label>{workifyComplete&&<label>Datum då källfilen exporterades (inte uppladdningsdatum)<input type="date" required value={workifySourceDate} disabled={busy} onChange={e=>setWorkifySourceDate(e.target.value)}/></label>}<p>Ofullständiga eller odaterade uttag sparas som observationer; redan verifierade order skyddas. Motstridiga versioner från samma dag granskas.</p></section>}
          {preview && <section className="panel"><div className="panel-head"><div><span className="section-kicker">Steg 3</span><h2>Kontrollera kolumnmappningen</h2></div><span className="row-count">{preview.totalRows} rader hittades</span></div><div className="mapping-grid">{selectedDefinition.fields.map((field) => <label key={field.key}><span>{field.label}{field.required && <b>*</b>}</span><select disabled={dataKind === "next_revenue"} value={mapping[field.key] ?? ""} onChange={(event) => setMapping((current) => ({ ...current, [field.key]: event.target.value }))}><option value="">Inte mappad</option>{preview.headers.map((header) => <option value={header} key={header}>{header}</option>)}</select></label>)}</div><div className="preview-table"><table><thead><tr>{preview.headers.slice(0,8).map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{preview.rows.slice(0,6).map((row, index) => <tr key={index}>{preview.headers.slice(0,8).map((header) => <td key={header}>{row[header] || "–"}</td>)}</tr>)}</tbody></table></div><div className="import-confirm"><div><ShieldCheck size={19}/><p><strong>Fail-closed import</strong><span>Ogiltiga eller osäkert mappade rader påverkar inte nyckeltalen.</span></p></div><button className="primary" disabled={!requiredComplete || !kindConfirmed || !!rulePreview.error || busy || (workifyPreview&&workifyComplete&&!workifySourceDate)} onClick={importFile}>{busy ? "Importerar…" : "Importera och spara"}</button></div></section>}
          {message && <div className={`message ${message.type}`}>{message.type === "success" ? <CheckCircle2 size={18}/> : <AlertTriangle size={18}/>} {message.text}{message.reconnect&&<a className="secondary" href="/kpi?view=import" target="_blank" rel="noopener noreferrer">Återanslut i ny flik</a>}</div>}
          </>}
          {!nextInvoiceImport&&!nextArticleImport&&!nextProjectImport&&<NextArticleImport key="manual-next-articles" onBusyChange={setNextArticleBusy}/>}
        </>}
      </div>}

      {view === "importhistorik" && <div className="content import-layout">{canManage?importHistory:<section className="panel"><p>Du saknar behörighet att se importhistoriken.</p></section>}</div>}

      {view === "accounts" && <div className="content"><section className="panel"><h2>Konton & kostnader</h2><details className="kpi-help"><summary>Om kontoreglerna</summary><p>KPI använder de daterade kontoreglerna i Humla Hub. Där styrs kostnadskategori och om kostnaden hör till fordonsresultatet.</p></details>{canManage ? <Link prefetch={false} className="primary" href={`/kpi/kontrollpanel?${periodQuery}&section=cost`}>Visa och hantera aktuella kontoregler</Link> : <p>En KPI-administratör kan hantera kontoreglerna i Kontrollpanelen.</p>}</section></div>}
      {view === "units" && <div className="content"><form className="period-form"><input type="hidden" name="view" value="units"/><label>Från<input type="date" name="from" defaultValue={from}/></label><label>Till<input type="date" name="to" defaultValue={to}/></label><button>Visa period</button></form>{canManage&&<CompoundUnitBuilder from={from}/>}<UnitManager units={units} report={unitReport} canManage={canManage} from={from} to={to}/></div>}

      {view === "transpa" && canManage && <><TranspaEvidencePanel data={transpaEvidence} from={from} to={to}/>{transpaVehicleTime && <div className="content"><section className="panel"><div className="panel-head"><div><span className="section-kicker">Fordonsbeläggning</span><h2>Arbetad tid per fordon – TransPA + NEXT</h2></div><Gauge size={20}/></div><p>{number.format(numeric(transpaVehicleTime.reported_hours))} rapporterade timmar i valt KPI-urval · {number.format(numeric(transpaVehicleTime.available_hours))} tillgängliga timmar.</p><div className="table-wrap"><table><thead><tr><th>Fordon</th><th>Arbetad tid</th><th>Tillgänglig tid</th><th>Beläggning</th><th>Rapporter</th></tr></thead><tbody>{transpaVehicleTime.vehicles?.map((vehicle)=><tr key={vehicle.vehicle_id}><td><strong>{vehicle.vehicle}</strong></td><td>{number.format(numeric(vehicle.occupied_hours))} h</td><td>{number.format(numeric(vehicle.available_hours))} h</td><td><span className="progress"><i style={{width:`${Math.min(numeric(vehicle.utilization),100)}%`}}/></span>{percentDisplay(vehicle.utilization)}</td><td>{vehicle.time_reports}</td></tr>)}</tbody></table></div></section></div>}</>}
      {view === "definitions" && <div className="content definitions-grid">
        <section className="panel"><div className="panel-head"><div><span className="section-kicker">Beräkningsmodell</span><h2>Transportavdelningens sex nyckeltal</h2></div><BarChart3 size={20}/></div><div className="formula-list"><div><strong>Omsättning</strong><code>Σ verifierade intäktsrader</code></div><div><strong>Resultat</strong><code>Omsättning − NEXT-kostnad − TransPA-personal − avskrivning</code></div><div><strong>Intäkt per lastbil</strong><code>(Omsättning − inhyrdas intäkter) / egna intäktsbärande lastbilar</code></div><div><strong>Beläggningsgrad fordon</strong><code>Belagda timmar / tillgängliga timmar</code></div><div><strong>Dieselkostnad</strong><code>Dieselkostnad / omsättning</code></div><div><strong>Debiteringsgrad chaufförer</strong><code>Debiterbara timmar / betalda timmar</code></div></div></section>
        <section className="panel architecture-panel"><div className="panel-head"><div><span className="section-kicker">API-förberedd</span><h2>Samma datakontrakt – ny transportväg</h2></div><Database size={20}/></div><div className="flow"><div><FileSpreadsheet size={20}/><span>PDF / Excel<strong>Manuell import nu</strong></span></div><ChevronRight/><div><Database size={20}/><span>KPI-datakontrakt<strong>Validerad data</strong></span></div><ChevronRight/><div><LayoutDashboard size={20}/><span>Humla Dashboard<strong>Samma beräkningar</strong></span></div></div><details className="kpi-help"><summary>Om API-integrationen</summary><p>När respektive API aktiveras ersätter datamotorn filtransporten. Humla Dashboard fortsätter läsa samma normaliserade fält och behöver inte byggas om.</p></details></section>
        <section className="panel governance"><div><ShieldCheck size={20}/><span><strong>Humla Hub äger reglerna</strong>Beräkningar, klassificeringar och fördelningar ligger i Humla Hub/Supabase.</span></div><div><Database size={20}/><span><strong>Datamotorn äger källdata</strong>API-inhämtning, identitet, provenance och dublettskydd hanteras bakom kulisserna.</span></div></section>
      </div>}
    </main>
  </KpiWorkspace></div>;
}

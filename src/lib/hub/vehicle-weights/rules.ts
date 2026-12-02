import type {RoadBearingClass} from './model';

// Trafikförordningen (1998:1276), 4 kap. 12–13 §§ och bilagorna 1–4.
// Avstånd anges i hela millimeter. Tabellens nedre gräns är inklusive.
const common: [number, number][] = [[0,11500],[1000,16000],[1300,18000],[1800,20000],[2000,21000],
  [2600,24000],[4400,25000],[4700,26000],[5200,27000],[5400,28000],[5600,29000],[5800,30000],[6000,31000]];
const bk1 = [6200,8250,8500,8750,9000,9250,9500,9750,10000,10250,10500,10750,11000,11250,11500,
  11750,12000,12500,13000,13500,14000,14500,15000,15500,16000,16500,17000,17500,18000,18500,19000,19600,20200];
const bk4 = [6200,6400,6800,7000,7200,7600,7800,8000,8200,8400,8600,8800,9000,9200,9400,9600,9800,
  10000,10200,10600,11000,11400,11800,12200,12600,13000,13400,13800,14200,14600,15000,15400,15800,
  16200,16600,17000,17400,17800,18200,18700,19200,19700,20200];
const tables = {
  BK1: [...common, ...bk1.map((mm,i): [number,number] => [mm,32000+i*1000])],
  BK4: [...common, ...bk4.map((mm,i): [number,number] => [mm,32000+i*1000])],
};
const bk1Trailer: [number,number][] = [[6600,33000],[6800,34000],[7000,35000],[7200,36000],[7600,37000],[7800,38000]];

export function tableKg(bk: RoadBearingClass, mm: number, trailer = false) {
  if(bk==='BK2'){
    if(mm<2000)return 16000;
    if(mm<2600)return 20000;
    if(mm<4800)return 22000;
    if(mm<5000)return 22160;
    if(mm<11400)return 22500+Math.floor((mm-5000)/200)*340;
    if(mm<13400)return 38000;
    if(mm<18500)return 38040+Math.floor((mm-13400)/200)*520;
    return 51400;
  }
  if(bk==='BK3'){
    if(mm<2000)return 12000;
    if(mm<22000)return 12500+Math.floor((mm-2000)/400)*500;
    return 37500+Math.floor((mm-22000)/200)*250;
  }
  const exception = bk === 'BK1' && trailer && mm >= 6600 && bk1Trailer.findLast(([start]) => start <= mm);
  return exception ? exception[1] : tables[bk].findLast(([start]) => start <= mm)![1];
}

export function axleKg(bk:RoadBearingClass,driven:boolean) {
  return bk==='BK3'?8000:bk==='BK2'||!driven?10000:11500;
}

export function groupKg(count: number, mm: number, enhanced: boolean, bk:RoadBearingClass='BK1') {
  if(bk==='BK2')return count===2?(mm<1000?11500:16000):(mm<2600?20000:22000);
  if(bk==='BK3')return count===2?(mm<1000?11500:12000):13000;
  if (count === 2) {
    if (mm < 1000) return 11500;
    if (mm < 1300) return 16000;
    if (mm < 1800) return enhanced ? 19000 : 18000;
    return 20000;
  }
  if (mm < 2600) return 21000;
  if (mm < 4400) return 24000;
  return mm < 4700 ? 25000 : 26000;
}

export function minimumGap(bk: RoadBearingClass, rear: number, front: number) {
  if (rear === 1 && front === 1) return 3000;
  if (bk==='BK2'||bk==='BK3')return rear===1||front===1||(rear===2&&front===2)?4000:Infinity;
  if (rear === 1 || front === 1) return 3000;
  if (bk === 'BK4' || (rear === 2 && front === 2)) return 4000;
  return 5000;
}

export const inWinter = (date: string) => date.slice(5) >= '11-10' || date.slice(5) <= '04-10';

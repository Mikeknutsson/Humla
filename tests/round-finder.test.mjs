import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createElement, Fragment} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import * as schedule from '../src/lib/hub/round-schedule.ts';

const today = '2026-12-02';
const tomorrow = '2026-12-03';
const source = readFileSync(new URL('../src/app/kpi/transportadministration/ruttplanering/round-finder.tsx', import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, esModuleInterop: true},
});
const evaluateModule = new Function('require', 'exports', 'React', outputText);

const job = (origin, destination, date = today, source = 'known') => ({
  id: [origin, destination, date].join('/'), title: 'Provkörning',
  origin, destination, date, source, status: 'available',
});

async function runPlanner(jobs, roads) {
  const values = [];
  let hook = 0;
  let pending;
  const react = {
    useState(initial) {
      const current = hook++;
      if (!(current in values)) values[current] = initial;
      return [values[current], update => {
        values[current] = typeof update === 'function' ? update(values[current]) : update;
      }];
    },
    useRef(initial) {
      return values[hook++] ??= {current: initial};
    },
    useEffect() {},
  };
  const maps = {
    async googleReturnRouteMatrix(_key, from, targets) {
      return targets.map(to => {
        const miles = roads[[from.address.split(',')[0], to.address.split(',')[0]].join('/')];
        return miles === undefined ? undefined : {miles: String(miles), driveMinutes: String(miles * 10 / 65 * 60)};
      });
    },
  };
  const modules = {
    react, './workspace.module.css': {},
    '@/app/_components/google-address-field': maps,
    '@/app/_components/google-maps-provider': {useGoogleMapsKey: () => 'test'},
    '@/lib/hub/round-schedule': schedule,
  };
  const exports = {};
  evaluateModule(name => modules[name], exports, {
    Fragment,
    createElement(type, props, ...children) {
      if (type === 'button' && children[0] === 'Hitta en runda') {
        pending = props.onClick;
      }
      return createElement(type, props, ...children);
    },
  });
  const render = () => {
    hook = 0;
    return exports.default({jobs, today});
  };
  render();
  await pending();
  return renderToStaticMarkup(render());
}

test('en lång tomstart till Vetlanda blir varken en runda eller ett lass att söka', async () => {
  const html = await runPlanner([job('Vetlanda', 'Pukavik')], {'Pukavik/Vetlanda': 17, 'Vetlanda/Pukavik': 17});
  assert.match(html, /Ingen runda med tillgängliga lass/);
  assert.doesNotMatch(html, /Vetlanda|Sök lass|Möjliga returlass/);
});

test('en ensam tillgänglig körning visas från dagen då lasset kan hämtas', async () => {
  const html = await runPlanner([job('Karlshamn', 'Pukavik', tomorrow)], {'Pukavik/Karlshamn': 3, 'Karlshamn/Pukavik': 15});
  assert.match(html, /Genomförbar avresa <strong>2026-12-03/);
  assert.match(html, /Karlshamn → Pukavik/);
  assert.doesNotMatch(html, /Avresa 2026-12-02/);
});

test('en planerad leverans till Vetlanda kan ge returförslag utan att räknas som en komplett runda', async () => {
  const html = await runPlanner([job('Pukavik', 'Vetlanda')], {'Pukavik/Vetlanda': 17, 'Vetlanda/Pukavik': 17});
  assert.match(html, /Ingen runda med tillgängliga lass/);
  assert.match(html, /Sök returlass från Vetlanda mot Pukavik/);
  assert.doesNotMatch(html, /Runda 1/);
});

test('en känd retur från samma lossningsort får ingå i en komplett runda', async () => {
  const html = await runPlanner([job('Pukavik', 'Vetlanda'), job('Vetlanda', 'Pukavik')], {
    'Pukavik/Vetlanda': 17, 'Vetlanda/Pukavik': 17,
  });
  assert.match(html, /Runda 1 · Avresa 2026-12-02 · 2 uppdrag/);
  assert.match(html, /0 mil tomt/);
});

test('en lång tomlänk mitt i rundan kringgår inte maxgränsen', async () => {
  const html = await runPlanner([job('Pukavik', 'Vetlanda'), job('Halmstad', 'Pukavik')], {
    'Pukavik/Vetlanda': 17, 'Vetlanda/Pukavik': 17,
    'Vetlanda/Halmstad': 18, 'Pukavik/Halmstad': 27, 'Halmstad/Pukavik': 27,
  });
  assert.doesNotMatch(html, /Runda 1|Halmstad/);
});

test('ett stående flislass kan starta en runda bara om ett annat uppdrag följer', async () => {
  for (const town of ['Vetlanda', 'Nybro']) {
    const outward = job('Pukavik', town, today, 'flexible');
    const roads = {['Pukavik/'+town]: 17, [town+'/Pukavik']: 17};
    const onlyWoodchips = await runPlanner([outward], roads);
    assert.match(onlyWoodchips, /Ingen runda med tillgängliga lass/);
    assert.doesNotMatch(onlyWoodchips, /Sök returlass|Runda 1/);

    const connected = await runPlanner([outward, job(town, 'Pukavik')], roads);
    assert.match(connected, /Runda 1 · Avresa 2026-12-02 · 2 uppdrag/);
    assert.match(connected, /Stående möjlighet – bekräfta avrop/);
    assert.match(connected, /0 mil tomt/);
  }
});

test('stående lass används aldrig som ett senare uppdrag i rundan', async () => {
  const html = await runPlanner([job('Pukavik', 'Vetlanda'), job('Vetlanda', 'Pukavik', today, 'flexible')], {
    'Pukavik/Vetlanda': 17, 'Vetlanda/Pukavik': 17,
  });
  assert.doesNotMatch(html, /Runda 1/);
  assert.match(html, /Sök returlass från Vetlanda mot Pukavik/);
});

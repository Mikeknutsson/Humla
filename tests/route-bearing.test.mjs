import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyBearing,pathMeters} from '../src/lib/hub/route-bearing.ts';

const point=(east,north=0)=>({lat:56+north/111195,lng:14+east/(111195*Math.cos(56*Math.PI/180))});
test('a short BK1 interruption is retained between BK4 sections',()=>{
  const path=[point(0),point(150),point(300)];
  const roads=[
    {roadClass:4,path:[point(0),point(125)]},
    {roadClass:1,path:[point(125),point(170)]},
    {roadClass:5,path:[point(170),point(300)]},
  ];
  const sections=classifyBearing(path,roads);
  assert.deepEqual(sections.map(s=>s.roadClass),[4,1,5]);
  assert.ok(sections[1].toMeters-sections[1].fromMeters>=30);
  assert.ok(Math.abs(sections.at(-1).toMeters-pathMeters(path))<1);
});

test('missing data remains unknown and a perpendicular flyover cannot classify a ramp',()=>{
  const path=[point(0),point(300)];
  const sections=classifyBearing(path,[
    {roadClass:4,path:[point(0),point(100)]},
    {roadClass:4,path:[point(150,-100),point(150,100)]},
  ]);
  assert.deepEqual(sections.map(s=>s.roadClass),[4,0]);
  assert.equal(classifyBearing(path,[])[0].roadClass,0);
});

test('nearby aligned roads with lower or unknown bearing are handled conservatively',()=>{
  const path=[point(0),point(100)];
  const road={roadClass:4,path};
  for(const code of [1,2,3,5,0]){
    assert.equal(classifyBearing(path,[road,{roadClass:code,path:[point(0,5),point(100,5)]}])[0].roadClass,code);
  }
  assert.equal(classifyBearing(path,[road,{roadClass:1,path:[point(0,14),point(100,14)]}])[0].roadClass,4);
});

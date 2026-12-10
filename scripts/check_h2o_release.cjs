#!/usr/bin/env node
/* Reproducible checks of the data and numerical evaluator shipped to readers. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const context = {window: {}, console};
vm.createContext(context);
for (const filename of ['h2o-release-data.js','no-physics.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets/viz',filename),'utf8'),context,{filename});
}
const data=context.window.H2O_RELEASE_DATA, physics=context.window.NOPhysics;
const browser=physics.selftest(data);
assert.ok(browser.passed,JSON.stringify(browser.failures));
const b=data.channels.release_1b1, a=data.channels.release_3a1, campaign=data.channels.campaign_1b1;
assert.deepEqual(Array.from(b.onePhoton,p=>p.energy_ev),Array.from({length:40},(_,i)=>i+1));
assert.deepEqual(Array.from(b.sidebands,p=>p.energy_ev),Array.from({length:28},(_,i)=>i+12));
assert.deepEqual(Array.from(a.onePhoton,p=>p.energy_ev),[8.507,11.6066,13.1564,14.7062]);
assert.deepEqual(Array.from(a.sidebands,p=>p.energy_ev),[13.1564]);
assert.equal(campaign.onePhoton.length,34);
assert.deepEqual(Array.from(campaign.refused_energies_ev),[22,23,24,25,32,34]);
assert.deepEqual(Array.from(campaign.missing_energies_ev),[22,23,24,25,32,34]);
for(const energy of campaign.refused_energies_ev)assert.ok(!campaign.onePhoton.some(p=>p.energy_ev===energy));
assert.equal(campaign.sidebands.length,0);
assert.ok(!b.reference&&!a.reference&&!campaign.reference,'No H2O experimental overlay');
assert.ok(Object.values(data.provenance.sha256).every(hash=>/^[0-9a-f]{64}$/.test(hash)));
const newRoot='benchmark_011/h2o_1b1/h2o_1b1_run';
const buildRecords=['benchmark_011/SOURCE.txt','benchmark_011/BUILD_DONE','benchmark_011/CLUSTER_TESTS_DONE'];
assert.ok(Object.keys(data.provenance.sha256).every(source=>source.startsWith(newRoot+'/')||buildRecords.includes(source)||source.startsWith('release/p2_1ce07e69/h2o_3a1_800nm/')||source.startsWith('h2o/scan_lc36_2305e56/')));
assert.ok(b.onePhoton.concat(b.sidebands).every(point=>point.source.startsWith(newRoot+'/')));
assert.equal(data.provenance.validation.length,1222);
assert.equal(data.provenance.benchmark_census.one_photon,40);
assert.equal(data.provenance.benchmark_census.sidebands,28);
assert.equal(data.provenance.benchmark_census.photon_pair_files,252);
assert.equal(data.provenance.benchmark_census.completion_records,70);
assert.equal(data.provenance.benchmark_census.provenance_dependency_checks,221);
assert.equal(data.provenance.benchmark_census.delay_csv_rows,280);
assert.equal(data.provenance.benchmark_census.expansion_origin_csv_rows,140);
assert.equal(data.meta.dataset_provenance.release_1b1.commit,'01c4c43f74ac0fc44564ce070355dfff30240fc9');
assert.equal(data.meta.dataset_provenance.release_1b1.snapshot,'2026-12-10');
assert.equal(data.meta.dataset_provenance.release_3a1.commit,'1ce07e69');
assert.equal(data.meta.dataset_provenance.release_3a1.snapshot,'2026-12-09');
assert.equal(data.meta.dataset_provenance.campaign_1b1.commit,'2305e56');
// Freeze the unrequested datasets, their independent reference vectors, and
// every original source checksum. Values are from the Dec 9 baseline payload.
const stable=value=>Array.isArray(value)?value.map(stable):(value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value);
for(const [key,prefix,expected] of [
  ['release_3a1','release/p2_1ce07e69/h2o_3a1_800nm/','0a4d951ef5eb9af0861f1c5b120c96b63f22ae7534accf4d3d31d399c7670fd3'],
  ['campaign_1b1','h2o/scan_lc36_2305e56/','30b2abedc48aeeccb8d38e3b0a93b6cf7624a65103f3b80fa81678b96fff2d2a']]){
  const retained={channel:data.channels[key],selftests:Object.fromEntries(Object.entries(data.selftests).map(([name,tests])=>[name,tests.filter(test=>test.channel===key)])),sources:Object.fromEntries(Object.entries(data.provenance.sha256).filter(([source])=>source.startsWith(prefix)))};
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(stable(retained))).digest('hex'),expected,key+' must remain unchanged');
}
let checks=0;
function close(actual,expected,tolerance,label){
  const error=Math.abs(actual-expected)/Math.max(1,Math.abs(expected));
  assert.ok(Number.isFinite(actual)&&error<tolerance,label+': '+error);checks++;return error;
}
function quadrature(n){
  const nodes=[],weights=[];
  for(let i=1;i<=n;i++){
    let z=Math.cos(Math.PI*(i-.25)/(n+.5)),derivative;
    for(let iteration=0;iteration<30;iteration++){
      let p0=1,p1=z;
      for(let l=2;l<=n;l++){const next=((2*l-1)*z*p1-(l-1)*p0)/l;p0=p1;p1=next;}
      derivative=n*(z*p1-p0)/(z*z-1);const delta=p1/derivative;z-=delta;if(Math.abs(delta)<1e-15)break;
    }
    nodes.push(z);weights.push(2/((1-z*z)*derivative*derivative));
  }return {nodes,weights};
}
const quad=quadrature(40),phiCount=75;
let integrations=0,worstIntegral=0;
for(const channel of Object.values(data.channels)){
  for(const index of [0,Math.floor(channel.onePhoton.length/2),channel.onePhoton.length-1]){
    const point=channel.onePhoton[index];
    for(let axis=0;axis<3;axis++){
      const eps=[0,0,0];eps[axis]=1;const evaluate=physics.prepareOnePhoton(point,eps);let integral=0;
      for(let i=0;i<quad.nodes.length;i++)for(let j=0;j<phiCount;j++)integral+=evaluate(Math.acos(quad.nodes[i]),2*Math.PI*j/phiCount)*quad.weights[i]*2*Math.PI/phiCount;
      worstIntegral=Math.max(worstIntegral,close(integral,point.sigma_mb['xyz'[axis]],2e-9,'4π cross section'));integrations++;
    }
  }
}
function product(hi,lo){return hi.reduce((v,h,i)=>[v[0]+h[0]*lo[i][0]+h[1]*lo[i][1],v[1]+h[1]*lo[i][0]-h[0]*lo[i][1]],[0,0]);}
function alignedDipole(point,axis){const result=Array.from({length:1369},()=>[0,0]);point.l.forEach((l,i)=>{result[l*l+l+point.m[i]]=point.D[axis][i];});return result;}
let tensorChecks=0,pairChecks=0,maskedNodes=0;
for(const channel of [b,a]){
  for(const sb of channel.sidebands){
    close(sb.omega_hartree*27.211386245988,channel===b?1:1.5498,1e-12,'IR photon energy');
    assert.equal(sb.origin,'expansion');const factor=24.188843265857/(2*sb.omega_hartree),pair=sb.one_photon_pair;
    const lo=channel[pair.lo.pool][pair.lo.index],hi=channel[pair.hi.pool][pair.hi.index];
    for(const [key,point,sign] of [['lo',lo,-1],['hi',hi,1]]){
      assert.equal(point.source,pair[key+'_source']);assert.equal(point.route,sb.route);
      close(point.energy_ev,sb.energy_ev+sign*sb.omega_hartree*27.211386245988,1e-10,'Exact harmonic pair');pairChecks++;
    }
    for(let q=0;q<3;q++){
      const r=product(sb.M_emi[q][q],sb.M_abs[q][q]);
      close(Math.atan2(r[1],r[0])*factor,sb.fixed_polarization['xyz'[q]].tau_R_as,1e-8,'Integrated Cartesian tau_R');
      const d=product(alignedDipole(hi,q),alignedDipole(lo,q));
      close(Math.atan2(d[1],d[0])*factor,sb.fixed_polarization['xyz'[q]].tau_1_as,1e-8,'Integrated Cartesian tau_1');tensorChecks+=2;
    }
    for(const angle of [0,90]){
      const c=Math.cos(angle*Math.PI/180)**2,interference=[0,0];
      for(let q=0;q<3;q++)for(let s=0;s<3;s++)for(let t=0;t<3;t++)for(let u=0;u<3;u++){
        const w=(2-c)/15*(q===t)*(s===u)+(3*c-1)/30*((q===s)*(t===u)+(q===u)*(s===t));
        const value=product(sb.M_emi[q][s],sb.M_abs[t][u]);interference[0]+=w*value[0];interference[1]+=w*value[1];
      }
      assert.equal(sb.lab[String(angle)].origin,'expansion');
      close(Math.atan2(interference[1],interference[0])*factor,sb.lab[String(angle)].tau_R_as,1e-8,'Full-nine-tensor lab tau_R');tensorChecks++;
    }
    const eps=physics.polarization(.713,1.121);
    for(const prepare of [()=>physics.prepareTwoPhoton(sb,eps),()=>physics.prepareOnePhotonDelay(sb,channel,eps)]){
      const evaluate=prepare(),first=evaluate(1.132,2.411),wrapped=evaluate(1.132,2.411+2*Math.PI);
      assert.ok(first.valid&&wrapped.valid);close(first.delay_as,wrapped.delay_as,1e-9,'Azimuthal periodicity');pairChecks++;
    }
    const node=physics.onePhotonDelay(sb,channel,1.1,0,channel===b?[0,0,1]:[0,1,0]);
    assert.equal(node.valid,false,'Reflection-symmetry zero must be masked');assert.equal(node.delay_as,null);assert.equal(node.contrast,null);maskedNodes++;
  }
}
const e13=b.sidebands.find(point=>point.energy_ev===13);
close(e13.fixed_polarization.z.tau_R_as,-30.73419378111971,1e-10,'Expansion-origin H2O E13 z marker');
assert.ok(Math.abs(e13.fixed_polarization.z.tau_R_as+33.823880)>3,'Must not mix the hole-centroid delay into expansion-origin data');
close(b.onePhoton.find(point=>point.energy_ev===34).sigma_mb.avg,3.245475375674204,1e-12,'Accepted benchmark E34');
console.log(JSON.stringify({browser,integrations,worstIntegral,tensorChecks,pairChecks,maskedNodes,numericChecks:checks,sourceFiles:Object.keys(data.provenance.sha256).length},null,2));

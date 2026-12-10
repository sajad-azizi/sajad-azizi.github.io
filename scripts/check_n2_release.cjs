#!/usr/bin/env node
/* Check exported production amplitudes in the same evaluator used by the page. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = {window: {}, console};
vm.createContext(context);
for (const file of ['n2-release-data.js', 'no-physics.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/viz', file), 'utf8'), context, {filename: file});
}
const data = context.window.N2_RELEASE_DATA;
const physics = context.window.NOPhysics;
const browser = physics.selftest(data);
assert.ok(browser.passed, JSON.stringify(browser.failures));
const release = data.channels.release_n2, campaign = data.channels.campaign_n2;
assert.deepEqual(Array.from(release.onePhoton, p => Number(p.energy_ev.toFixed(7))), Array.from(release.requested_energies_ev));
assert.deepEqual(Array.from(release.sidebands, p => Number(p.energy_ev.toFixed(7))), Array.from(release.requested_sidebands_ev));
assert.ok(release.onePhoton.length > 9 && release.sidebands.length > 3, 'The full benchmark supersedes the earlier spot checks');
assert.equal(release.onePhoton.some(p => Math.abs(p.energy_ev - 17) < 1e-8), true);
assert.equal(release.missing_energies_ev.length, 0);
assert.equal(campaign.onePhoton.length, 39);
assert.equal(campaign.onePhoton.some(p => Math.abs(p.energy_ev - 17) < 1e-8), false);
assert.deepEqual(Array.from(campaign.missing_energies), [17]);
assert.equal(campaign.sidebands.length, 0);
assert.equal(release.reference.energy_ev.length, 40);
assert.equal(data.meta.validation.one_photon_csv_rows, release.onePhoton.length);
assert.equal(data.meta.validation.delay_csv_rows, 5*release.sidebands.length);
assert.equal(data.meta.validation.completion_records, release.onePhoton.length + release.sidebands.length + 2);
assert.equal(data.meta.validation.raw_two_photon_files, 9*release.sidebands.length);
assert.equal(data.meta.source_root, 'benchmark_011/n2/n2_run');
assert.match(data.meta.commit, /^[0-9a-f]{40}$/);
assert.equal(data.meta.dataset_provenance.release_n2.source_root, data.meta.source_root);
assert.equal(data.meta.dataset_provenance.release_n2.commit, data.meta.commit);
assert.equal(data.meta.dataset_provenance.campaign_n2.commit, 'e381753f');
assert.ok(release.onePhoton.every(point=>point.source.startsWith(data.meta.source_root+'/scan/')));
assert.ok(release.sidebands.every(point=>point.source.startsWith(data.meta.source_root+'/sidebands/')));
assert.ok(data.meta.sources.every(source => /^[0-9a-f]{64}$/.test(source.sha256)));
let baselineUnchanged = null;
const baselineFlag = process.argv.indexOf('--baseline');
if (baselineFlag >= 0) {
  assert.ok(process.argv[baselineFlag+1], '--baseline needs a previous browser asset');
  const previous = {window: {}};
  vm.createContext(previous);
  vm.runInContext(fs.readFileSync(process.argv[baselineFlag+1], 'utf8'), previous);
  const baseline = previous.window.N2_RELEASE_DATA;
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(campaign), plain(baseline.channels.campaign_n2));
  assert.deepEqual(plain(release.reference), plain(baseline.channels.release_n2.reference));
  assert.deepEqual(plain(data.selftests.onePhoton.filter(t=>t.channel==='campaign_n2')),
    plain(baseline.selftests.onePhoton.filter(t=>t.channel==='campaign_n2')));
  baselineUnchanged = true;
}

function close(actual, expected, tolerance, label) {
  const error = Math.abs(actual - expected) / Math.max(1, Math.abs(expected));
  assert.ok(Number.isFinite(actual) && error < tolerance, label + ': ' + error);
  return error;
}
function gaussLegendre(n) {
  const nodes = [], weights = [];
  for (let i = 1; i <= n; i++) {
    let z = Math.cos(Math.PI * (i - 0.25) / (n + 0.5)), derivative;
    for (let iteration = 0; iteration < 30; iteration++) {
      let p0 = 1, p1 = z;
      for (let l = 2; l <= n; l++) { const next = ((2*l-1)*z*p1-(l-1)*p0)/l; p0=p1; p1=next; }
      derivative = n * (z * p1 - p0) / (z*z - 1);
      const delta = p1 / derivative;
      z -= delta;
      if (Math.abs(delta) < 1e-15) break;
    }
    nodes.push(z);
    weights.push(2 / ((1-z*z)*derivative*derivative));
  }
  return {nodes, weights};
}
// Degree-72 products are integrated exactly by this angular quadrature.
const quadrature = gaussLegendre(40), phiCount = 75;
let integrationChecks = 0, worstIntegral = 0, tensorChecks = 0, pairChecks = 0, maskedNodes = 0;
for (const channel of Object.values(data.channels)) {
  for (const index of [0, Math.floor(channel.onePhoton.length / 2), channel.onePhoton.length - 1]) {
    const point = channel.onePhoton[index];
    for (let axis = 0; axis < 3; axis++) {
      const eps = [0,0,0]; eps[axis] = 1;
      const evaluate = physics.prepareOnePhoton(point, eps);
      let integral = 0;
      for (let i = 0; i < quadrature.nodes.length; i++) {
        for (let phi = 0; phi < phiCount; phi++) {
          integral += evaluate(Math.acos(quadrature.nodes[i]), 2*Math.PI*phi/phiCount) * quadrature.weights[i] * 2*Math.PI/phiCount;
        }
      }
      worstIntegral = Math.max(worstIntegral, close(integral, point.sigma_mb[['x','y','z'][axis]], 2e-9, 'Angular cross-section integral'));
      integrationChecks++;
    }
  }
}
function product(hi, lo) {
  return hi.reduce((value, h, i) => [value[0] + h[0]*lo[i][0] + h[1]*lo[i][1],
    value[1] + h[1]*lo[i][0] - h[0]*lo[i][1]], [0,0]);
}
for (const sb of release.sidebands) {
  assert.equal(sb.M_abs.length,3); assert.equal(sb.M_emi.length,3);
  for (const tensor of [sb.M_abs,sb.M_emi]) for (const firstPhoton of tensor) {
    assert.equal(firstPhoton.length,3);
    for (const secondPhoton of firstPhoton) assert.equal(secondPhoton.length,sb.l.length);
  }
  close(sb.omega_hartree * 27.211386245988, 1, 1e-12, 'Release probe energy');
  const factor = 24.188843265857 / (2 * sb.omega_hartree);
  for (let q = 0; q < 3; q++) {
    const value = product(sb.M_emi[q][q], sb.M_abs[q][q]);
    close(Math.atan2(value[1], value[0])*factor, sb.cartesian[['x','y','z'][q]].tau_R_as, 1e-8, 'Integrated Cartesian RABBITT delay');
    tensorChecks++;
  }
  for (const angle of [0,90]) {
    const c = Math.cos(angle*Math.PI/180)**2, interference = [0,0];
    for (let q=0;q<3;q++) for (let s=0;s<3;s++) for (let t=0;t<3;t++) for (let u=0;u<3;u++) {
      const w=(2-c)/15*(q===t)*(s===u)+(3*c-1)/30*((q===s)*(t===u)+(q===u)*(s===t));
      const value=product(sb.M_emi[q][s],sb.M_abs[t][u]);
      interference[0]+=w*value[0]; interference[1]+=w*value[1];
    }
    close(Math.atan2(interference[1],interference[0])*factor, sb.lab[String(angle)].tau_R_as, 1e-8, 'Full-tensor lab delay');
    tensorChecks++;
  }
  const pair=sb.one_photon_pair;
  for (const key of ['lo','hi']) {
    const ref=pair[key], point=release[ref.pool][ref.index];
    assert.equal(point.source,pair[key+'_source']);
    close(point.energy_ev,sb.energy_ev+(key==='lo'?-1:1),1e-10,'Exact finite-difference pair');
    pairChecks++;
  }
  const eps=physics.polarization(.713,1.121);
  for (const prepare of [() => physics.prepareTwoPhoton(sb,eps),() => physics.prepareOnePhotonDelay(sb,release,eps)]) {
    const evaluate=prepare(), first=evaluate(1.132,2.411), wrapped=evaluate(1.132,2.411+2*Math.PI);
    assert.ok(first.valid && wrapped.valid);
    close(first.delay_as,wrapped.delay_as,1e-9,'Azimuthal periodicity');
    pairChecks++;
  }
  for (const [theta, polarization] of [[Math.PI/2,[0,0,1]],[0,[1,0,0]]]) {
    const node=physics.onePhotonDelay(sb,release,theta,0,polarization);
    assert.equal(node.valid,false,'The symmetry-forbidden one-photon direction is a node');
    assert.equal(node.delay_as,null,'A zero-yield direction must not display a phase delay');
    assert.equal(node.contrast,null,'A zero-yield direction must not display a contrast');
    maskedNodes++;
  }
}
console.log(JSON.stringify({browser,integrationChecks,worstIntegral,tensorChecks,pairChecks,maskedNodes,
  releaseEnergies:release.onePhoton.length,campaignEnergies:campaign.onePhoton.length,
  sidebands:release.sidebands.length,sourceFiles:data.meta.sources.length,baselineUnchanged},null,2));

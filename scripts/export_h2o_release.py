#!/usr/bin/env python3
"""Refresh the completed 1 eV H2O benchmark; preserve the other datasets.

Run with the read-only, small-file cluster mirror as --cache. No development
build outputs are accepted. M receives the final (-i)^l Coulomb phase; D is
already phased. Every refreshed sideband is checked against expansion-origin
postprocess files. The existing 800 nm 3a1 and historical 1b1 objects, reference
vectors and source records are copied without recomputing or replacing them.
"""
import argparse
import copy
import csv
import hashlib
import json
import re
import tomllib
from pathlib import Path

import h5py
import numpy as np
from scipy.special import gammaln, lpmv, loggamma

EV = 27.211386245988
AS = 24.188843265857
MB = 28.0028520539
Q = [1, -1, 0]
TAG = ['p1', 'm1', '0']


def scalar(f, key):
    return float(np.asarray(f[key][()]).reshape(-1)[0])


def complex_array(f, stem):
    return np.asarray(f[stem + '_real']) + 1j * np.asarray(f[stem + '_imag'])


def channels(n):
    l = np.floor(np.sqrt(np.arange(n))).astype(int)
    return l, np.arange(n) - l * l - l


def pairs(values):
    return np.stack((values.real, values.imag), axis=-1).tolist()


def harmonics(l, m, theta, phi):
    a = np.abs(m)
    y = np.exp(.5 * (np.log(2 * l + 1) - np.log(4 * np.pi) + gammaln(l - a + 1) - gammaln(l + a + 1)))
    y *= lpmv(a, l, np.cos(theta)) * (-1.) ** a
    y *= np.where(m > 0, np.sqrt(2) * np.cos(a * phi), np.where(m < 0, np.sqrt(2) * np.sin(a * phi), 1))
    return y


def phase_observable(a, e, y, omega):
    av, ev = a @ y, e @ y
    ia, ie = abs(av) ** 2, abs(ev) ** 2
    ba, be = np.sum(abs(a * y)), np.sum(abs(e * y))
    valid = bool(ba > 0 and be > 0 and abs(av) / ba > 1e-10 and abs(ev) / be > 1e-10
                 and ia > 1e-12 * np.sum(abs(a) ** 2) / (4 * np.pi)
                 and ie > 1e-12 * np.sum(abs(e) ** 2) / (4 * np.pi))
    strength = float((ia + ie) / 2)
    return dict(valid=valid, strength=strength,
                delay_as=float(np.angle(ev * av.conjugate()) * AS / (2 * omega)) if valid else None,
                contrast=float(min(1., np.sqrt(ia * ie) / strength)) if valid else None)


class Export:
    def __init__(self, cache):
        self.cache = cache
        self.sources = {}
        self.checks = []
        self.raw = {}
        self.tests = dict(onePhoton=[], twoPhoton=[], onePhotonDelay=[])

    def record(self, path):
        source = str(path.relative_to(self.cache))
        self.sources[source] = hashlib.sha256(path.read_bytes()).hexdigest()
        return source

    def check(self, actual, expected, label, rtol=2e-8, atol=1e-7):
        if not np.allclose(actual, expected, rtol=rtol, atol=atol):
            raise ValueError(f'{label}: {actual!r} != {expected!r}')
        self.checks.append(dict(label=label, maximum_absolute_error=float(np.max(abs(np.asarray(actual) - expected)))))

    def dipole(self, path):
        source = self.record(path)
        with h5py.File(path) as f:
            for key in ['partial_wave_phase_applied', 'coulomb_phase_applied', 'conversion_plus_convention', 'normalization_energy_normalized', 'gauge_length', 'far_field_consumer_mode']:
                assert scalar(f, key) == 1, (source, key)
            assert scalar(f, 'initial_state_molden_index') == 4
            assert abs(scalar(f, 'ipot_used_ev') - 13.43) < 1e-10
            assert scalar(f, 'l_cont') == 36
            d = complex_array(f, 'D')
            l, m = channels(d.shape[-1])
            sigma = np.array([scalar(f, 'sigma_' + q + '_bohr2') * MB for q in 'xyz'])
            prefactors = sigma / np.sum(abs(d) ** 2, axis=1)
            prefactor = float(np.mean(prefactors))
            self.check(prefactors, prefactor, source + ': differential normalization', atol=1e-10)
            self.check(np.mean(sigma), scalar(f, 'sigma_megabarn'), source + ': mean cross section')
            mask = np.max(abs(d), axis=0) > np.max(abs(d)) * 1e-12
            omitted = float(np.sum(abs(d[:, ~mask]) ** 2) / np.sum(abs(d) ** 2))
            assert omitted < 1e-20
            point = dict(energy_ev=round(scalar(f, 'energy') * EV, 8), photon_ev=round(scalar(f, 'omega_hartree') * EV, 8),
                         D=pairs(d[:, mask]), l=l[mask].tolist(), m=m[mask].tolist(), prefactor_mb=prefactor,
                         sigma_mb=dict(zip('xyz', sigma.tolist()), avg=scalar(f, 'sigma_megabarn')), beta=scalar(f, 'beta'),
                         source=source, route='far field', omitted_norm_fraction=omitted)
        self.raw[source] = (d, l, m)
        return point

    def sideband(self, directory, result_dir, dipoles, ip, expected_omega_ev=1.):
        raw_a, raw_e = [], []
        expected_energy = float(directory.name[2:])
        stamp = None
        for qi, q in enumerate(Q):
            ar, er = [], []
            for si, s in enumerate(Q):
                filename = 'M_q' + TAG[qi] + ('' if qi == si else '_s' + TAG[si]) + '.h5'
                path = directory / filename
                source = self.record(path)
                with h5py.File(path) as f:
                    assert scalar(f, 'q') == q
                    assert (scalar(f, 'q_second_photon') if 'q_second_photon' in f else q) == s
                    for key in ['chi_gates_passed_abs', 'chi_gates_passed_emi', 'conversion_plus_convention', 'far_field_consumer_mode', 'chi_projection']:
                        assert scalar(f, key) == 1, (source, key)
                    for key in ['chi_gates_advisory_abs', 'chi_gates_advisory_emi']:
                        assert scalar(f, key) == 0, (source, key)
                    assert scalar(f, 'paper_channel_phase_applied') == 0
                    assert scalar(f, 'dipole_origin') == 0, 'Expected expansion-origin raw M'
                    assert scalar(f, 'hole_molden_index') == 4
                    assert scalar(f, 'hole_is_initial_state') == 1
                    assert scalar(f, 'l_cont') == 36 and scalar(f, 'n_psi') == 1369
                    assert abs(scalar(f, 'omega_ev') - expected_omega_ev) < 1e-12
                    assert abs(scalar(f, 'omega_hartree') * EV - expected_omega_ev) < 1e-12
                    for field, offset in [('energy_abs', -1), ('energy_final', 0), ('energy_emi', 1)]:
                        assert abs(scalar(f, field) * EV - expected_energy - offset * expected_omega_ev) < 1e-7, (source, field)
                    this_stamp = tuple(scalar(f, key) for key in ['energy_abs', 'energy_final', 'energy_emi', 'omega_hartree', 'eta_final', 'target_charge', 'l_cont', 'n_psi'])
                    if stamp is None:
                        stamp = this_stamp
                    else:
                        assert np.allclose(this_stamp, stamp, rtol=0, atol=1e-13), 'Inconsistent Cartesian photon-pair stamps'
                    for arm in ['abs', 'emi']:
                        assert scalar(f, 'overlap_identity_defect_' + arm) < scalar(f, 'overlap_identity_tolerance')
                    a, e = complex_array(f, 'M_abs').reshape(-1), complex_array(f, 'M_emi').reshape(-1)
                    l, m = channels(a.size)
                    phase = (-1j) ** l * np.exp(1j * np.imag(loggamma(l + 1 + 1j * scalar(f, 'eta_final'))))
                    ar.append(a * phase)
                    er.append(e * phase)
                    energy, omega = scalar(f, 'energy_final') * EV, scalar(f, 'omega_hartree')
            raw_a.append(ar)
            raw_e.append(er)
        a, e = np.array(raw_a), np.array(raw_e)
        lo = min(range(len(dipoles)), key=lambda i: abs(dipoles[i]['energy_ev'] - energy + omega * EV))
        hi = min(range(len(dipoles)), key=lambda i: abs(dipoles[i]['energy_ev'] - energy - omega * EV))
        assert abs(dipoles[lo]['energy_ev'] - energy + omega * EV) < 1e-7
        assert abs(dipoles[hi]['energy_ev'] - energy - omega * EV) < 1e-7
        dlo = self.raw[dipoles[lo]['source']][0]
        dhi = self.raw[dipoles[hi]['source']][0]
        fixed = {}
        for qi in range(3):
            path = result_dir / ('delays_expansion_q' + TAG[qi] + '.h5')
            self.record(path)
            with h5py.File(path) as f:
                assert scalar(f, 'dipole_origin') == 0
                assert abs(scalar(f, 'omega_hartree') - omega) < 1e-13
                assert abs(scalar(f, 'energy_final') * EV - energy) < 1e-7
                tr = np.angle(np.vdot(a[qi, qi], e[qi, qi])) * AS / (2 * omega)
                t1 = np.angle(np.vdot(dlo[qi], dhi[qi])) * AS / (2 * omega)
                self.check(tr, scalar(f, 'tau_R_as'), str(path.relative_to(self.cache)) + ': coherent tau_R')
                self.check(t1, scalar(f, 'tau_1_as'), str(path.relative_to(self.cache)) + ': exact-pair tau_1')
                fixed['xyz'[qi]] = dict(tau_R_as=scalar(f, 'tau_R_as'), tau_1_as=scalar(f, 'tau_1_as'), tau_cc_as=scalar(f, 'tau_cc_as'))
        lab = {}
        delta = np.eye(3)
        for angle in [0, 90]:
            moment = np.zeros((3, 3, 3, 3))
            for i, j, k, v in np.ndindex(moment.shape):
                direct = delta[i, k] * delta[j, v]
                exchange = delta[i, j] * delta[k, v] + delta[i, v] * delta[j, k]
                moment[i, j, k, v] = (direct + exchange) / 15 if angle == 0 else (4 * direct - exchange) / 30
            product = np.einsum('ijc,klc,ijkl->', e, a.conjugate(), moment)
            strengths = [float(np.einsum('ijc,klc,ijkl->', arr, arr.conjugate(), moment).real) for arr in [a, e]]
            path = result_dir / f'lab_expansion_{angle}.h5'
            self.record(path)
            with h5py.File(path) as f:
                assert scalar(f, 'dipole_origin') == 0
                assert abs(scalar(f, 'omega_hartree') - omega) < 1e-13
                assert abs(scalar(f, 'energy_final') * EV - energy) < 1e-7
                expected_product = scalar(f, 'interference_real') + 1j * scalar(f, 'interference_imag')
                self.check(product, expected_product, str(path.relative_to(self.cache)) + ': full-nine-tensor lab interference')
                self.check(strengths, np.array([scalar(f, 'strength_absorption'), scalar(f, 'strength_emission')]), str(path.relative_to(self.cache)) + ': lab strengths')
                self.check(np.angle(product) * AS / (2 * omega), scalar(f, 'tau_R_as'), str(path.relative_to(self.cache)) + ': lab tau_R')
                self.check(np.angle(np.vdot(dlo, dhi)) * AS / (2 * omega), scalar(f, 'tau_1_as'), str(path.relative_to(self.cache)) + ': lab tau_1')
                lab[str(angle)] = {key: scalar(f, key) for key in ['tau_R_as', 'tau_1_as', 'tau_cc_as', 'fringe_depth']}
                lab[str(angle)]['origin'] = 'expansion'
        mask = np.max(abs(np.stack([a, e])), axis=(0, 1, 2)) > np.max(abs(np.stack([a, e]))) * 1e-12
        omitted = float(np.sum(abs(a[..., ~mask]) ** 2 + abs(e[..., ~mask]) ** 2) / np.sum(abs(a) ** 2 + abs(e) ** 2))
        assert omitted < 1e-20
        point = dict(energy_ev=round(energy, 8), photon_ev=round(energy + ip, 8), order=None,
                     omega_hartree=omega, l=l[mask].tolist(), m=m[mask].tolist(),
                     M_abs=pairs(a[..., mask]), M_emi=pairs(e[..., mask]), origin='expansion',
                     source=str(directory.relative_to(self.cache)), route='far field', lab=lab, fixed_polarization=fixed,
                     omitted_norm_fraction=omitted,
                     one_photon_pair=dict(method='finite_difference_pair', lo=dict(pool='onePhoton', index=lo),
                                          hi=dict(pool='onePhoton', index=hi), lo_source=dipoles[lo]['source'],
                                          hi_source=dipoles[hi]['source'], lo_energy_ev=dipoles[lo]['energy_ev'],
                                          hi_energy_ev=dipoles[hi]['energy_ev'], spacing_ev=2 * omega * EV))
        self.raw[point['source']] = (a, e, l, m, dlo, dhi)
        return point

    def selftests(self, key, dataset):
        geometries = [(1.13, .47, [.3, .4, np.sqrt(.75)]), (.61, 2.19, [1, 0, 0]),
                      (1.72, .82, [0, 1, 0]), (2.31, 1.07, [0, 0, 1])]
        for index, point in enumerate(dataset['onePhoton']):
            d, l, m = self.raw[point['source']]
            for theta, phi, eps in geometries:
                y = harmonics(l, m, theta, phi)
                value = float(abs(np.array(eps) @ d @ y) ** 2 * point['prefactor_mb'])
                self.tests['onePhoton'].append(dict(channel=key, index=index, theta=theta, phi=phi, eps=eps, expected=value))
        for index, point in enumerate(dataset['sidebands']):
            a, e, l, m, dlo, dhi = self.raw[point['source']]
            for theta, phi, eps in geometries:
                y = harmonics(l, m, theta, phi)
                vector = np.array(eps)
                for name, av, ev in [('twoPhoton', np.einsum('i,j,ijk->k', vector, vector, a), np.einsum('i,j,ijk->k', vector, vector, e)),
                                     ('onePhotonDelay', vector @ dlo, vector @ dhi)]:
                    expected = phase_observable(av, ev, y, point['omega_hartree'])
                    self.tests[name].append(dict(channel=key, index=index, theta=theta, phi=phi, eps=eps, expected=expected))

    def completed(self, directory, program):
        """Require the production program's successful result and matching input."""
        done_path, provenance_path = directory / 'DONE', directory / 'PROVENANCE'
        self.record(done_path)
        self.record(provenance_path)
        done = tomllib.loads(done_path.read_text())
        provenance = tomllib.loads(provenance_path.read_text())
        assert done['done']['status'] == 'result' and done['done']['exit_code'] == 0, directory
        assert provenance['program']['name'] == program
        assert provenance['program']['version'] == program + ' 0.1.1'
        if program != 'emol_preprocess':
            inp = provenance['input']
            assert inp['hole'] == 4 and inp['ionisation_potential'] == 13.43
            assert inp['omega'] == 1 and inp['l_cont'] == 36 and inp['l_exch'] == 20
            assert inp['L'] == 120 and inp['dr'] == .01 and inp['r_max'] == 200
        deck_path = directory / 'input.toml'
        self.record(deck_path)
        deck_hash = hashlib.sha256(deck_path.read_bytes()).hexdigest()
        assert provenance['derived']['input_file_sha256'] == deck_hash
        return done, provenance

    def compare_tables(self, root, dataset):
        """Compare every exported energy and expansion-origin delay to the run's CSVs."""
        one_path, delay_path = root / 'results/one_photon.csv', root / 'results/delays.csv'
        self.record(one_path)
        self.record(delay_path)
        one_rows = list(csv.DictReader(one_path.open()))
        assert len(one_rows) == len(dataset['onePhoton'])
        by_energy = {point['energy_ev']: point for point in dataset['onePhoton']}
        for row in one_rows:
            assert row['status'] == 'result'
            energy = float(row['energy_eV'])
            point = by_energy[energy]
            for axis in 'xyz':
                self.check(point['sigma_mb'][axis], float(row['sigma_' + axis + '_Mb']), f'CSV E{energy:g}: sigma_{axis}')
            for actual, field in [(point['sigma_mb']['avg'], 'sigma_Mb'), (point['beta'], 'beta'), (point['photon_ev'], 'photon_energy_eV')]:
                self.check(actual, float(row[field]), f'CSV E{energy:g}: {field}')
        delay_rows = list(csv.DictReader(delay_path.open()))
        assert len(delay_rows) == 10 * len(dataset['sidebands'])
        assert all(row['status'] == 'result' and float(row['omega_eV']) == 1 for row in delay_rows)
        by_energy = {point['energy_ev']: point for point in dataset['sidebands']}
        seen = set()
        for row in delay_rows:
            if row['dipole_origin'] != 'expansion_origin':
                continue
            energy = float(row['sideband_eV'])
            point = by_energy[energy]
            key = (energy, row['frame'], row['polarisation'])
            assert key not in seen
            seen.add(key)
            if row['frame'] == 'molecular':
                output = point['fixed_polarization'][row['polarisation']]
            else:
                assert row['frame'] == 'lab'
                output = point['lab'][{'parallel': '0', 'perpendicular': '90'}[row['polarisation']]]
            for field in ['tau_R_as', 'tau_1_as', 'tau_cc_as']:
                self.check(output[field], float(row[field]), f'CSV Ef{energy:g} {row["frame"]}/{row["polarisation"]}: {field}')
        assert len(seen) == 5 * len(dataset['sidebands'])

    def build(self, baseline, run_relative, snapshot):
        # The existing 800 nm release and historical campaign are intentionally
        # carried forward verbatim; this refresh reads only the new 1 eV run.
        baseline_text = baseline.read_text()
        old = json.loads(baseline_text.split('window.H2O_RELEASE_DATA=', 1)[1].rstrip(';\n'))
        result = copy.deepcopy(old)
        root = self.cache / run_relative
        benchmark = self.cache / 'benchmark_011'
        for filename in ['SOURCE.txt', 'BUILD_DONE', 'CLUSTER_TESTS_DONE']:
            self.record(benchmark / filename)
        source = (benchmark / 'SOURCE.txt').read_text()
        commit = re.search(r'commit ([0-9a-f]{40})', source).group(1)
        assert 'tag v0.1.1' in source
        for filename in ['BUILD_DONE', 'CLUSTER_TESTS_DONE']:
            text = (benchmark / filename).read_text()
            assert re.search(r'^rc 0$', text, re.MULTILINE), filename
        assert '100% tests passed, 0 tests failed out of 3' in (benchmark / 'CLUSTER_TESTS_DONE').read_text()
        post_done, post_provenance = self.completed(root / 'results', 'emol_postprocess')
        input_done, input_provenance = self.completed(root / 'inputs', 'emol_preprocess')
        completed_records = {'inputs': input_done['done'], 'results': post_done['done']}
        provenance_records = {'inputs': input_provenance, 'results': post_provenance}
        deck = tomllib.loads((root / 'results/input.toml').read_text())
        expected_energies = sorted(deck['scatter']['energies'])
        expected_sidebands = sorted(deck['rabbitt']['sidebands'])
        assert deck['rabbitt']['omega'] == 1
        scan_dirs = sorted((root / 'scan').glob('E*'), key=lambda p: float(p.name[1:]))
        sideband_dirs = sorted((root / 'sidebands').glob('Ef*'), key=lambda p: float(p.name[2:]))
        assert [float(p.name[1:]) for p in scan_dirs] == expected_energies
        assert [float(p.name[2:]) for p in sideband_dirs] == expected_sidebands
        assert post_done['postprocess']['one_photon_result'] == len(scan_dirs)
        assert post_done['postprocess']['delays_result'] == 10 * len(sideband_dirs)
        for key in ['one_photon_refused', 'one_photon_not_computed', 'delays_refused', 'delays_not_computed']:
            assert post_done['postprocess'][key] == 0
        scan_done = {}
        dipoles = []
        for directory in scan_dirs:
            done, provenance = self.completed(directory, 'emol_scatter')
            assert provenance['derived']['energy'] == float(directory.name[1:])
            assert 'VERDICT PASS' in done['scatter']['far_field_verdict']
            scan_done[directory.name] = done['done']
            completed_records['scan/' + directory.name] = done['done']
            provenance_records['scan/' + directory.name] = provenance
            point = self.dipole(directory / 'dipole.h5')
            assert abs(point['energy_ev'] - provenance['derived']['energy']) < 1e-7
            dipoles.append(point)
        sidebands = []
        for directory in sideband_dirs:
            done, provenance = self.completed(directory, 'emol_rabbitt')
            completed_records['sidebands/' + directory.name] = done['done']
            provenance_records['sidebands/' + directory.name] = provenance
            energy = float(directory.name[2:])
            assert provenance['derived']['omega'] == 1 and provenance['derived']['energy_final'] == energy
            reads = provenance['read']
            for index in range(2, 5):
                referenced = scan_done[reads[f'read_{index}'].split('/')[-1]]
                assert reads[f'read_{index}_run_id'] == referenced['run_id']
                assert reads[f'read_{index}_finished'] == referenced['finished']
            assert sorted(p.name for p in directory.glob('M_q*.h5')) == sorted('M_q' + TAG[q] + ('' if q == s else '_s' + TAG[s]) + '.h5' for q in range(3) for s in range(3))
            sidebands.append(self.sideband(directory, root / 'results/sidebands' / directory.name, dipoles, 13.43, 1.))
        dependency_checks = 0
        for provenance in provenance_records.values():
            reads = provenance.get('read', {})
            for key, relative in reads.items():
                if not re.fullmatch(r'read_\d+', key):
                    continue
                referenced = completed_records[relative]
                assert reads[key + '_run_id'] == referenced['run_id']
                assert reads[key + '_finished'] == referenced['finished']
                dependency_checks += 1
        dataset = dict(label='H₂O 1b₁ · release 0.1.1 · 1 eV', orbital='1b₁', kind='release',
                       onePhoton=dipoles, extraDipoles=[], sidebands=sidebands, infrared_ev=1., ip_ev=13.43,
                       max_energy_gap=1.01, notes=[
                           f'Completed release 0.1.1 benchmark: {len(dipoles)} one-photon energies and {len(sidebands)} sidebands.',
                           'IR photon energy 1 eV. Every requested energy and sideband was accepted.',
                           'Expansion-origin amplitudes and delays. Directional panels use parallel, linearly polarized XUV and IR fields.'])
        self.compare_tables(root, dataset)
        self.selftests('release_1b1', dataset)
        result['channels']['release_1b1'] = dataset
        for key in self.tests:
            result['selftests'][key] = self.tests[key] + [test for test in old['selftests'][key] if test['channel'] != 'release_1b1']
        preserved_prefixes = ('release/p2_1ce07e69/h2o_3a1_800nm/', 'h2o/scan_lc36_2305e56/')
        preserved_sources = {key: value for key, value in old['provenance']['sha256'].items() if key.startswith(preserved_prefixes)}
        preserved_checks = [check for check in old['provenance']['validation'] if check['label'].startswith(preserved_prefixes)]
        preserved_digests = {}
        for key in ['release_3a1', 'campaign_1b1']:
            retained = dict(channel=result['channels'][key], selftests={name: [test for test in result['selftests'][name] if test['channel'] == key] for name in self.tests})
            preserved_digests[key] = hashlib.sha256(json.dumps(retained, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()
            assert result['channels'][key] == old['channels'][key]
            for name in self.tests:
                assert [test for test in result['selftests'][name] if test['channel'] == key] == [test for test in old['selftests'][name] if test['channel'] == key]
        result['meta'].update(snapshot=snapshot, commit=commit)
        result['meta']['dataset_provenance'] = {
            'release_1b1': dict(snapshot=snapshot, release='0.1.1', commit=commit, source_root=run_relative),
            'release_3a1': dict(snapshot='2026-12-09', release='0.1.1', commit='1ce07e69', source_root='release/p2_1ce07e69/h2o_3a1_800nm/user/h2o_3a1_800nm_run'),
            'campaign_1b1': dict(snapshot='2026-12-09', release='historical campaign', commit='2305e56', source_root='h2o/scan_lc36_2305e56')}
        result['provenance'] = dict(cluster_root='/hppfs/scratch/08/di35ker/emol/',
                                    sha256={**preserved_sources, **self.sources}, validation=preserved_checks + self.checks,
                                    exporter='scripts/export_h2o_release.py', preserved_dataset_sha256=preserved_digests,
                                    benchmark_census=dict(one_photon=len(dipoles), sidebands=len(sidebands), photon_pair_files=9*len(sidebands),
                                                          accepted_scatter=len(scan_done), accepted_sidebands=len(sidebands),
                                                          one_photon_csv_rows=len(dipoles), delay_csv_rows=10*len(sidebands),
                                                          expansion_origin_csv_rows=5*len(sidebands), completion_records=len(completed_records),
                                                          provenance_dependency_checks=dependency_checks, completion_finished=post_done['done']['finished']))
        return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path('/tmp/emol-benchmark-011-20261210/h2o'))
    parser.add_argument('--baseline', type=Path, help='Existing payload whose 800 nm and historical datasets must remain unchanged; defaults to --output.')
    parser.add_argument('--run-root', default='benchmark_011/h2o_1b1/h2o_1b1_run')
    parser.add_argument('--snapshot', default='2026-12-10')
    parser.add_argument('--output', type=Path, default=Path('assets/viz/h2o-release-data.js'))
    args = parser.parse_args()
    exporter = Export(args.cache)
    result = exporter.build(args.baseline or args.output, args.run_root, args.snapshot)
    args.output.write_text('/* Generated from verified eMOL release/campaign artifacts. See scripts/export_h2o_release.py. */\nwindow.H2O_RELEASE_DATA=' + json.dumps(result, separators=(',', ':'), allow_nan=False) + ';\n')
    print(json.dumps({key: dict(one_photon=len(value['onePhoton']), sidebands=len(value['sidebands'])) for key, value in result['channels'].items()}, indent=2))
    print(f"Validated {len(exporter.checks)} benchmark comparisons; retained {len(result['provenance']['validation']) - len(exporter.checks)} prior validation records. Wrote {args.output.stat().st_size:,} bytes.")

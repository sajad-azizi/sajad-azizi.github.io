#!/usr/bin/env python3
"""Export only the copied N2 production/release artifacts, never build tests.

The cache preserves paths relative to /hppfs/scratch/08/di35ker/emol. Fetch
small dipole, M, delay, lab, DONE/PROVENANCE, CSV and input files before
running this script. The completed benchmark_011 release is the active data;
the recorded earlier campaign is retained separately and unchanged.
Scientific sources and the remote cluster are read-only.
"""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
import re
import tomllib

import h5py
import numpy as np
from scipy.special import gammaln, loggamma, lpmv

EV = 27.211386245988
AS = 24.188843265857
MB = 28.0028520539
IP = 17.06
ROOT = Path(__file__).resolve().parents[1]
BENCHMARK = Path('benchmark_011')
RELEASE = BENCHMARK / 'n2/n2_run'
CAMPAIGN = Path('dev/n2_production_on_e381753f')
AXES = ('x', 'y', 'z')
QS = (1, -1, 0)
QSUFFIX = ('p1', 'm1', '0')
GEOMETRIES = [(0., 0., 0., 0.), (math.pi, 0., 0., 0.),
              (math.pi / 2, 0., 0., math.pi / 2),
              (.731, 1.123, .431, .927), (2.238, 4.193, 1.728, 2.113),
              (1.122, 2.641, 4.211, 1.338)]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def close(actual, expected, message, tolerance=1e-9):
    require(abs(actual - expected) <= tolerance * max(1., abs(expected)), message)


def packed(values):
    return np.stack((values.real, values.imag), axis=-1).tolist()


def sparse(values):
    peak = np.max(abs(values), axis=tuple(range(values.ndim - 1)))
    keep = np.flatnonzero(peak > np.max(peak) * 1e-12)
    lost = float(np.sum(abs(values[..., peak <= np.max(peak) * 1e-12]) ** 2) / np.sum(abs(values) ** 2))
    require(lost < 1e-20, 'Sparse export loses significant amplitude weight')
    l = np.floor(np.sqrt(keep)).astype(int)
    return keep, l.tolist(), (keep - l * l - l).tolist(), lost


def harmonics(size, theta, phi):
    indices = np.arange(size)
    l = np.floor(np.sqrt(indices)).astype(int)
    m = indices - l * l - l
    a = abs(m)
    norm = np.sqrt((2 * l + 1) / (4 * math.pi) * np.exp(gammaln(l - a + 1) - gammaln(l + a + 1)))
    polar = norm * lpmv(a, l, math.cos(theta)) * (-1.) ** a
    return polar * np.where(m == 0, 1., math.sqrt(2.) * np.where(m > 0, np.cos(a * phi), np.sin(a * phi)))


def polarization(alpha, beta):
    return np.array([math.cos(alpha) * math.sin(beta), math.sin(alpha) * math.sin(beta), math.cos(beta)])


def phase_observable(lo, hi, y, omega):
    a, e = np.sum(lo * y), np.sum(hi * y)
    ia, ie = abs(a) ** 2, abs(e) ** 2
    ca = abs(a) / np.sum(abs(lo * y)) if np.sum(abs(lo * y)) else 0.
    ce = abs(e) / np.sum(abs(hi * y)) if np.sum(abs(hi * y)) else 0.
    valid = bool(ca > 1e-10 and ce > 1e-10 and
                 ia > 1e-12 * np.sum(abs(lo) ** 2) / (4 * math.pi) and
                 ie > 1e-12 * np.sum(abs(hi) ** 2) / (4 * math.pi))
    strength = float((ia + ie) / 2)
    return {'delay_as': float(np.angle(e * np.conj(a)) * AS / (2 * omega)) if valid else None,
            'strength': strength, 'contrast': float(min(1., math.sqrt(ia * ie) / strength)) if valid else None,
            'valid': valid}


class Export:
    def __init__(self, cache, source):
        self.cache, self.source = cache, source
        self.sources = {}
        self.tests = {'onePhoton': [], 'twoPhoton': [], 'onePhotonDelay': []}
        self.checks = {'dipoles': 0, 'raw_two_photon_files': 0, 'cartesian_delays': 0,
                       'one_photon_pair_delays': 0, 'lab_tensor_delays': 0, 'completion_records': 0,
                       'one_photon_csv_rows': 0, 'delay_csv_rows': 0}
        self.stages = {}

    def track(self, path, kind='cluster'):
        path = Path(path)
        relative = path.relative_to(self.cache if kind == 'cluster' else self.source).as_posix()
        self.sources[(kind, relative)] = {'kind': kind, 'path': relative,
                                        'bytes': path.stat().st_size,
                                        'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
        return path

    def h5(self, path):
        return h5py.File(self.track(path), 'r')

    def stage(self, directory, program):
        """Require accepted products and one consistent input/read lineage."""
        done = tomllib.loads(self.track(directory / 'DONE').read_text())
        provenance = tomllib.loads(self.track(directory / 'PROVENANCE').read_text())
        require(done['done']['status'] == 'result' and done['done']['exit_code'] == 0,
                'Run did not complete successfully: ' + str(directory))
        require(provenance['program']['name'] == program and
                provenance['program']['version'] == program + ' 0.1.1', 'Wrong release producer')
        require(provenance['derived']['input_file_sha256'] == self.input_hash,
                'Artifact belongs to a different input file')
        require(provenance['input'] == self.flat_input, 'Mixed scientific input provenance')
        for key, source in provenance.get('read', {}).items():
            if re.fullmatch(r'read_\d+', key):
                require(source in self.stages, 'Unverified input stage: ' + source)
                require(provenance['read'][key + '_run_id'] == self.stages[source]['run_id'],
                        'Stale dependency run: ' + source)
                require(provenance['read'][key + '_finished'] == self.stages[source]['finished'],
                        'Stale dependency completion: ' + source)
        name = directory.relative_to(self.cache / RELEASE).as_posix()
        self.stages[name] = done['done']
        self.checks['completion_records'] += 1
        return done, provenance

    def benchmark_records(self):
        source = self.track(self.cache / BENCHMARK / 'SOURCE.txt').read_text()
        match = re.search(r'tag (v0\.1\.1), commit ([0-9a-f]{40}), tree ([0-9a-f]{40})', source)
        require(match, 'Missing release identity')
        self.commit, self.tree = match[2], match[3]
        tarball = re.search(r'tarball .*?sha256 ([0-9a-f]{64})', source)
        require(tarball, 'Missing release archive identity')
        build = self.track(self.cache / BENCHMARK / 'BUILD_DONE').read_text()
        tests = self.track(self.cache / BENCHMARK / 'CLUSTER_TESTS_DONE').read_text()
        require(re.search(r'^rc 0$', build, re.M) and re.search(r'^rc 0$', tests, re.M),
                'Release build or cluster tests failed')
        require('tarball_sha256 ' + tarball[1] in build and '100% tests passed' in tests,
                'Build source or cluster test summary differs')
        input_path = self.track(self.cache / RELEASE.parent / 'n2.toml')
        self.input_hash = hashlib.sha256(input_path.read_bytes()).hexdigest()
        self.input = tomllib.loads(input_path.read_text())
        self.flat_input = {key: value for group in self.input.values() for key, value in group.items()}
        require(self.input['preprocess']['hole'] == 4 and self.input['preprocess']['l_cont'] == 36,
                'Wrong N2 initial orbital or continuum basis')
        close(self.input['scatter']['ionisation_potential'], IP, 'Wrong N2 input threshold')
        close(self.input['rabbitt']['omega'], 1., 'Only the 1 eV benchmark is supported')
        self.expected_energies = sorted(self.input['scatter']['energies'])
        self.expected_sidebands = sorted(self.input['rabbitt']['sidebands'])
        for values in (self.expected_energies, self.expected_sidebands):
            require(len(values) == len(set(values)) and all(e > 0 for e in values), 'Invalid requested energy list')
        self.stage(self.cache / RELEASE / 'inputs', 'emol_preprocess')

    def dipole(self, path):
        with self.h5(path) as f:
            for key in ('partial_wave_phase_applied', 'coulomb_phase_applied', 'normalization_energy_normalized',
                        'conversion_plus_convention', 'gauge_length', 'regular_origin_version', 'far_field_consumer_mode'):
                require(float(f[key][()]) == 1., 'Invalid N2 dipole stamp: ' + key)
            require('recovery_full_width_control' not in f and 'eigen_one_thread_control' not in f,
                    'Development control is not production data')
            close(float(f['initial_state_molden_index'][()]), 4, 'Wrong N2 initial orbital')
            d = f['D_real'][()] + 1j * f['D_imag'][()]
            require(d.shape == (3, 37 ** 2) and np.all(np.isfinite(d)), 'Invalid N2 dipole basis')
            sigma = {key: float(f['sigma_' + key + '_bohr2'][()]) * MB for key in AXES}
            sigma['avg'] = float(f['sigma_megabarn'][()])
            close(sigma['avg'], sum(sigma[k] for k in AXES) / 3, 'Cross-section averaging mismatch')
            prefactors = np.array([sigma[key] / np.sum(abs(d[q]) ** 2) for q, key in enumerate(AXES)])
            require(np.ptp(prefactors) / np.mean(prefactors) < 1e-9, 'Cartesian cross-section normalization differs')
            energy = float(f['energy'][()]) * EV
            photon = float(f['omega_hartree'][()]) * EV
            close(photon - energy, IP, 'Wrong N2 ionization potential')
            keep, l, m, lost = sparse(d)
            point = {'energy_ev': energy, 'photon_ev': photon, 'sigma_mb': sigma,
                     'beta': float(f['beta'][()]), 'prefactor_mb': float(np.mean(prefactors)),
                     'route': 'far field', 'source': path.relative_to(self.cache).as_posix(),
                     'l': l, 'm': m, 'D': packed(d[:, keep]), 'dropped_weight_fraction': lost,
                     'at_pole': bool(float(f['amplitude_k_at_pole'][()]))}
        self.checks['dipoles'] += 1
        return point, d

    def one_photon(self, dataset, directory, expected):
        paths = sorted(directory.glob('E*/dipole.h5'), key=lambda p: float(p.parent.name[1:]))
        found = [float(p.parent.name[1:]) for p in paths]
        require(found == expected, 'Unexpected N2 energy census: ' + str(found))
        points, dense = [], []
        for i, path in enumerate(paths):
            if dataset == 'campaign_n2':
                done = self.track(path.parent / 'RUN_DONE').read_text()
                require(re.search(r'\brc 0\b', done), 'Campaign run not accepted: ' + str(path))
            else:
                _, provenance = self.stage(path.parent, 'emol_scatter')
                close(provenance['derived']['energy'], found[i], 'Wrong scatter provenance energy')
            p, d = self.dipole(path)
            close(p['energy_ev'], found[i], 'Dipole differs from its energy directory')
            points.append(p); dense.append(d)
            for theta, phi, alpha, beta in GEOMETRIES:
                eps = polarization(alpha, beta)
                expected_sigma = float(abs(np.dot(eps, d) @ harmonics(d.shape[-1], theta, phi)) ** 2 * p['prefactor_mb'])
                self.tests['onePhoton'].append({'channel': dataset, 'index': i, 'theta': theta, 'phi': phi,
                                               'eps': eps.tolist(), 'expected': expected_sigma})
        return points, dense

    def sidebands(self, points, dense):
        result = []
        directories = sorted((self.cache / RELEASE / 'sidebands').glob('Ef*'), key=lambda p: float(p.name[2:]))
        require([float(p.name[2:]) for p in directories] == self.expected_sidebands, 'Sideband census differs from input')
        for si, directory in enumerate(directories):
            energy = float(directory.name[2:])
            _, provenance = self.stage(directory, 'emol_rabbitt')
            close(provenance['derived']['energy_final'], energy, 'Wrong sideband provenance energy')
            close(provenance['derived']['omega'], 1., 'Wrong sideband provenance probe')
            require(len(list(directory.glob('M_q*.h5'))) == 9, 'A full nine-component tensor is required')
            readings = self.cache / RELEASE / 'results/sidebands' / directory.name
            a, e = np.zeros((3, 3, 37 ** 2), complex), np.zeros((3, 3, 37 ** 2), complex)
            for q in range(3):
                for s in range(3):
                    name = 'M_q%s%s.h5' % (QSUFFIX[q], '' if q == s else '_s' + QSUFFIX[s])
                    with self.h5(directory / name) as f:
                        require(int(f['q'][()]) == QS[q], 'Wrong first photon component')
                        require(int(f['q_second_photon'][()]) == QS[s] if 'q_second_photon' in f else q == s, 'Wrong second photon component')
                        for key, value in [('dipole_origin', 0), ('paper_channel_phase_applied', 0), ('conversion_plus_convention', 1),
                                           ('chi_projection', 1), ('chi_gates_passed_abs', 1), ('chi_gates_passed_emi', 1),
                                           ('chi_gates_advisory_abs', 0), ('chi_gates_advisory_emi', 0), ('far_field_consumer_mode', 1)]:
                            require(float(f[key][()]) == value, 'Invalid two-photon stamp: ' + key)
                        omega = float(f['omega_hartree'][()]); ef = float(f['energy_final'][()]) * EV
                        close(ef, energy, 'Sideband directory energy mismatch'); close(omega * EV, 1., 'Benchmark probe is not 1 eV')
                        eta = float(f['eta_final'][()])
                        l = np.floor(np.sqrt(np.arange(37 ** 2))).astype(int)
                        phase = (-1j) ** l * np.exp(1j * np.imag(loggamma(l + 1 + 1j * eta)))
                        a[q, s] = (f['M_abs_real'][()] + 1j * f['M_abs_imag'][()]).ravel() * phase
                        e[q, s] = (f['M_emi_real'][()] + 1j * f['M_emi_imag'][()]).ravel() * phase
                        for side in ('abs', 'emi'):
                            require(float(f['overlap_identity_defect_' + side][()]) <= float(f['overlap_identity_tolerance'][()]), 'Overlap gate failed')
                    self.checks['raw_two_photon_files'] += 1
            pair = []
            for sign in (-1, 1):
                matches = [(i, p, d) for i, (p, d) in enumerate(zip(points, dense))
                           if abs(p['energy_ev'] - (energy + sign * omega * EV)) < 1e-8]
                require(len(matches) == 1, 'Missing exact harmonic dipole pair')
                pair.append(matches[0])
            (lo_i, lo_p, lo), (hi_i, hi_p, hi) = pair
            close(provenance['derived']['energy_absorption'], lo_p['energy_ev'], 'Wrong absorption dependency')
            close(provenance['derived']['energy_emission'], hi_p['energy_ev'], 'Wrong emission dependency')
            scalar = {}
            for q, suffix in enumerate(QSUFFIX):
                with self.h5(readings / ('delays_expansion_q%s.h5' % suffix)) as f:
                    tau = float(np.angle(np.sum(e[q, q] * np.conj(a[q, q]))) * AS / (2 * omega))
                    tau1 = float(np.angle(np.sum(hi[q] * np.conj(lo[q]))) * AS / (2 * omega))
                    close(tau, float(f['tau_R_as'][()]), 'Stored two-photon scalar mismatch', 1e-8)
                    close(tau1, float(f['tau_1_as'][()]), 'Stored one-photon baseline mismatch', 1e-8)
                    scalar[AXES[q]] = {k: float(f[k][()]) for k in ('tau_R_as', 'tau_1_as', 'tau_cc_as')}
                    close(scalar[AXES[q]]['tau_R_as'], scalar[AXES[q]]['tau_1_as'] + scalar[AXES[q]]['tau_cc_as'], 'Delay decomposition mismatch')
                self.checks['cartesian_delays'] += 1; self.checks['one_photon_pair_delays'] += 1
            lab = {}
            for angle in (0, 90):
                c = math.cos(math.radians(angle)) ** 2
                interference = 0j
                for q in range(3):
                    for s in range(3):
                        for t in range(3):
                            for u in range(3):
                                weight = (2 - c) / 15 * (q == t) * (s == u) + (3 * c - 1) / 30 * ((q == s) * (t == u) + (q == u) * (s == t))
                                interference += weight * np.sum(e[q, s] * np.conj(a[t, u]))
                with self.h5(readings / ('lab_expansion_%d.h5' % angle)) as f:
                    lab[str(angle)] = {k: float(f[k][()]) for k in ('tau_R_as', 'tau_1_as', 'tau_cc_as', 'fringe_depth')}
                    close(float(np.angle(interference) * AS / (2 * omega)), lab[str(angle)]['tau_R_as'], 'Lab full-tensor contraction mismatch', 1e-8)
                    baseline = float(np.angle(np.sum(hi * np.conj(lo))) * AS / (2 * omega))
                    close(baseline, lab[str(angle)]['tau_1_as'], 'Lab one-photon contraction mismatch', 1e-8)
                self.checks['lab_tensor_delays'] += 1
            keep, ls, ms, lost = sparse(np.stack((a, e)))
            sb = {'energy_ev': ef, 'photon_ev': ef + IP, 'omega_hartree': omega, 'origin': 'expansion', 'route': 'far field',
                  'source': directory.relative_to(self.cache).as_posix(), 'l': ls, 'm': ms,
                  'M_abs': packed(a[..., keep]), 'M_emi': packed(e[..., keep]), 'lab': lab, 'cartesian': scalar,
                  'dropped_weight_fraction': lost,
                  'one_photon_pair': {'method': 'finite_difference_pair', 'lo': {'pool': 'onePhoton', 'index': lo_i},
                                     'hi': {'pool': 'onePhoton', 'index': hi_i}, 'lo_source': lo_p['source'], 'hi_source': hi_p['source'],
                                     'lo_energy_ev': lo_p['energy_ev'], 'hi_energy_ev': hi_p['energy_ev'],
                                     'spacing_ev': hi_p['energy_ev'] - lo_p['energy_ev']}}
            result.append(sb)
            for theta, phi, alpha, beta in GEOMETRIES:
                eps = polarization(alpha, beta); y = harmonics(a.shape[-1], theta, phi)
                for kind, absorption, emission in [('twoPhoton', np.einsum('q,s,qsl->l', eps, eps, a), np.einsum('q,s,qsl->l', eps, eps, e)),
                                                   ('onePhotonDelay', eps @ lo, eps @ hi)]:
                    self.tests[kind].append({'channel': 'release_n2', 'index': si, 'theta': theta, 'phi': phi,
                                             'eps': eps.tolist(), 'expected': phase_observable(absorption, emission, y, omega)})
        return result

    def build(self):
        self.benchmark_records()
        release, rdense = self.one_photon('release_n2', self.cache / RELEASE / 'scan', self.expected_energies)
        campaign, _ = self.one_photon('campaign_n2', self.cache / CAMPAIGN, [e for e in range(1, 41) if e != 17])
        refusal = self.track(self.cache / CAMPAIGN / 'E17/RUN_DONE').read_text().strip()
        require('rc 5' in refusal, 'Historical E17 refusal is not documented')
        sidebands = self.sidebands(release, rdense)
        done, post = self.stage(self.cache / RELEASE / 'results', 'emol_postprocess')
        summary = done['postprocess']
        require(summary['one_photon_result'] == len(release) and summary['delays_result'] == 10 * len(sidebands),
                'Postprocess counts disagree with exported products')
        require(all(summary[key] == 0 for key in ('one_photon_refused', 'one_photon_not_computed',
                                                   'delays_refused', 'delays_not_computed')),
                'Benchmark contains refused or uncomputed products')
        with self.track(self.cache / RELEASE / 'results/one_photon.csv').open() as handle:
            rows = list(csv.DictReader(handle))
        require(len(rows) == len(release), 'One-photon CSV count differs')
        by_energy = {float(row['energy_eV']): row for row in rows}
        require(len(by_energy) == len(rows), 'Duplicate one-photon CSV rows')
        for energy, point in zip(self.expected_energies, release):
            row = by_energy[energy]
            require(row['status'] == 'result', 'One-photon CSV status is not result')
            close(point['sigma_mb']['avg'], float(row['sigma_Mb']), 'CSV averaged cross section mismatch', 1e-12)
            close(point['beta'], float(row['beta']), 'CSV anisotropy mismatch', 1e-12)
            close(point['photon_ev'], float(row['photon_energy_eV']), 'CSV photon energy mismatch', 1e-12)
            for axis in AXES:
                close(point['sigma_mb'][axis], float(row['sigma_' + axis + '_Mb']), 'CSV Cartesian cross section mismatch', 1e-12)
            self.checks['one_photon_csv_rows'] += 1
        with self.track(self.cache / RELEASE / 'results/delays.csv').open() as handle:
            rows = list(csv.DictReader(handle))
        require(len(rows) == 10 * len(sidebands), 'Delay CSV count differs')
        for row in rows:
            require(row['status'] == 'result', 'Delay CSV status is not result')
            close(float(row['omega_eV']), 1., 'CSV probe energy differs')
        expansion = [row for row in rows if row['dipole_origin'] == 'expansion_origin']
        require(len(expansion) == 5 * len(sidebands), 'Expansion-origin CSV census differs')
        indexed = {(float(row['sideband_eV']), row['frame'], row['polarisation']): row for row in expansion}
        require(len(indexed) == len(expansion), 'Duplicate expansion-origin delay rows')
        for energy, sb in zip(self.expected_sidebands, sidebands):
            for frame, pol, result in ([('molecular', axis, sb['cartesian'][axis]) for axis in AXES] +
                                       [('lab', 'parallel', sb['lab']['0']), ('lab', 'perpendicular', sb['lab']['90'])]):
                row = indexed[(energy, frame, pol)]
                for key in ('tau_R_as', 'tau_1_as', 'tau_cc_as'):
                    close(result[key], float(row[key]), 'CSV coherent delay mismatch', 1e-12)
                self.checks['delay_csv_rows'] += 1
        reference_path = self.source / 'emol/validation/N2/epolyscat/epolyscat_beta_tau_reference.csv'
        self.track(reference_path, 'reference')
        with reference_path.open() as handle:
            rows = list(csv.DictReader(line for line in handle if not line.startswith('#')))
        reference = {'label': 'Independent ePolyScat · Lmax 18',
                     'source': reference_path.relative_to(self.source).as_posix()}
        for key, field in [('energy_ev', 'E_eV'), ('sigma_mb', 'sigma_L18_Mb'), ('beta', 'beta_L18'), ('tau_as', 'tau_TDL_L18_as')]:
            reference[key] = [float(row[field]) if row[field] else None for row in rows]
        common = {'orbital': '3σg', 'ip_ev': IP, 'infrared_ev': 1., 'max_energy_gap': 1.01,
                  'extraDipoles': [], 'reference': reference}
        return {'meta': {'molecule': 'N2', 'default_dataset': 'release_n2', 'release': '0.1.1', 'commit': self.commit,
                         'snapshot': '2026-12-10', 'remote_root': '/hppfs/scratch/08/di35ker/emol',
                         'source_root': RELEASE.as_posix(), 'release_tree': self.tree,
                         'postprocess_finished': done['done']['finished'],
                         'dataset_provenance': {
                             'release_n2': {'snapshot': '2026-12-10', 'release': '0.1.1', 'commit': self.commit,
                                            'source_root': RELEASE.as_posix()},
                             'campaign_n2': {'snapshot': '2026-12-09', 'release': 'earlier campaign', 'commit': 'e381753f',
                                             'source_root': CAMPAIGN.as_posix()}},
                         'notes': ['The completed release 0.1.1 benchmark and the older production campaign are separate datasets.',
                                   'The N₂ production probe has photon energy 1 eV; it is not the 800 nm water 3a1 case.',
                                   'All nine Cartesian photon pairs are retained. The final-state phase is (−i)^L exp(iσL).',
                                   'One-photon delays use matched E±1 eV dipoles and are finite differences, not infinitesimal Wigner derivatives.',
                                   'Lab-frame averages are computed but were not validated as physical benchmarks in release 0.1.1.'],
                         'validation': {'passed': True, **self.checks},
                         'sources': [self.sources[key] for key in sorted(self.sources)]},
                'channels': {'release_n2': {**common, 'label': 'N₂ 3σg · release 0.1.1', 'kind': 'release',
                                             'notes': [f'{len(release)} completed one-photon samples from {self.expected_energies[0]:g}–{self.expected_energies[-1]:g} eV and '
                                                       f'{len(sidebands)} sidebands from {self.expected_sidebands[0]:g}–{self.expected_sidebands[-1]:g} eV.',
                                                       'All requested benchmark products completed successfully. The earlier release spot checks are superseded by this full scan.',
                                                       'E17 is an accepted release result; the older campaign refused this energy.'],
                                             'requested_energies_ev': self.expected_energies,
                                             'requested_sidebands_ev': self.expected_sidebands,
                                             'missing_energies_ev': [], 'refused_energies_ev': [],
                                             'onePhoton': release, 'sidebands': sidebands},
                             'campaign_n2': {**common, 'label': 'N₂ 3σg · earlier campaign', 'kind': 'campaign',
                                             'notes': ['39 accepted energies from 1–40 eV. E17 was refused and remains a gap.', refusal],
                                             'missing_energies': [17], 'missing_energies_ev': [17],
                                             'refused_energies_ev': [17], 'onePhoton': campaign, 'sidebands': []}},
                'selftests': self.tests}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, required=True)
    parser.add_argument('--source-root', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=ROOT / 'assets/viz/n2-release-data.js')
    parser.add_argument('--baseline', type=Path, help='Previous browser asset: verify the historical campaign and its numeric references are unchanged')
    args = parser.parse_args()
    data = Export(args.cache.resolve(), args.source_root.resolve()).build()
    if args.baseline:
        previous = json.loads(args.baseline.read_text().split('window.N2_RELEASE_DATA = ', 1)[1].rstrip(';\n'))
        require(data['channels']['campaign_n2'] == previous['channels']['campaign_n2'], 'Historical campaign changed')
        require(data['channels']['release_n2']['reference'] == previous['channels']['release_n2']['reference'], 'Independent ePolyScat reference changed')
        old_tests = [test for test in previous['selftests']['onePhoton'] if test['channel'] == 'campaign_n2']
        new_tests = [test for test in data['selftests']['onePhoton'] if test['channel'] == 'campaign_n2']
        require(new_tests == old_tests, 'Historical numeric reference vectors changed')
        data['meta']['validation']['historical_baseline_unchanged'] = True
    text = '/* Verified N2 release/campaign amplitudes; generated by scripts/export_n2_release.py. */\nwindow.N2_RELEASE_DATA = ' + json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')) + ';\n'
    args.output.write_text(text)
    print(json.dumps({'bytes': len(text.encode()), 'checks': data['meta']['validation'],
                      'onePhoton': {k: len(v['onePhoton']) for k, v in data['channels'].items()},
                      'twoPhoton': {k: len(v['sidebands']) for k, v in data['channels'].items()},
                      'sources': len(data['meta']['sources'])}, indent=2))


if __name__ == '__main__':
    main()

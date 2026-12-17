// Run only the UI in a throwaway copy of the pinned upstream source distribution.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compressCaptures } from './fixtures.mjs'

const [zip, dest] = process.argv.slice(2)
if (!zip || !dest || existsSync(dest))
  throw Error('Supply the 25.0 source ZIP and a new output directory')
const directory = fileURLToPath(new URL('.', import.meta.url))
const java = process.env.JAVA_HOME
if (!java || !/^JAVA_VERSION="21[."]/m.test(readFileSync(join(java, 'release'), 'utf8')))
  throw Error('Set JAVA_HOME to a JDK 21 installation')
const scratch = mkdtempSync(join(tmpdir(), 'fragpipe-ui-'))
function verify(file, digest) {
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== digest)
    throw Error('Unexpected checksum for ' + file)
}
try {
  verify(zip, '8f502af5aa113ee76304445c819063a55482f382a35d8c5afaeea97438b95736')
  execFileSync(join(java, 'bin/jar'), ['xf', resolve(zip)], { cwd: scratch })
  const root = join(scratch, 'FragPipe-25.0')
  const gui = join(root, 'FragPipe-GUI')
  const src = join(gui, 'src/main/java/org/nesvilab/fragpipe')
  // The v25 Gradle build fetches the proprietary engine suite even for UI tests.
  // Use just the public compile-time dependencies and a checksum-pinned IO library.
  const jar = join(gui, 'batmass-io-1.36.5.jar')
  execFileSync('curl', [
    '--fail',
    '--silent',
    '--show-error',
    '--location',
    '--retry',
    '2',
    'https://raw.githubusercontent.com/Nesvilab/FragPipe/24.0/tools/batmass-io-1.36.5.jar',
    '-o',
    jar,
  ])
  verify(jar, 'be2fa172d5c0d9011fc6f31df8c592d6b22f9b702c76122f90ff694ea2f7d40f')
  const deps = readFileSync(join(gui, 'build.gradle'), 'utf8')
    .split('\n')
    .filter((line) => /^    (implementation ['g]|testImplementation 'junit)/.test(line))
  const harness = readFileSync(join(directory, 'ui.gradle'), 'utf8')
  writeFileSync(join(gui, 'build.gradle'), harness.replace('// UPSTREAM_LIBRARIES', deps.join('\n')))
  writeFileSync(join(gui, 'settings.gradle'), "rootProject.name = 'ui-reference'\n")
  rmSync(join(gui, 'buildSrc'), { recursive: true })
  copyFileSync(join(directory, 'CaptureTest.java'), join(gui, 'src/test/java/CaptureTest.java'))
  copyFileSync(join(directory, 'NoProcesses.java'), join(gui, 'src/test/java/NoProcesses.java'))
  copyFileSync(join(directory, 'edits.properties'), join(gui, 'edits.properties'))

  // Replace only whole methods in the isolated build. Unexpected source changes are fatal.
  function replaceMethod(file, signature, body) {
    const path = join(src, file + '.java')
    const code = readFileSync(path, 'utf8')
    const offset = code.indexOf(signature)
    if (offset < 0 || code.lastIndexOf(signature) !== offset) throw Error(signature)
    const indent = code.slice(code.lastIndexOf('\n', offset) + 1, offset).match(/^ */)[0]
    const start = code.indexOf('{', offset)
    const end = code.indexOf('\n' + indent + '}', start)
    if (start < 0 || end < 0) throw Error(signature)
    writeFileSync(path, code.slice(0, start + 1) + '\n' + body + code.slice(end))
  }
  // This harness constructs tabs directly. No startup updater, tool installer or job runner.
  replaceMethod(
    'FragpipeLocations',
    'List<Path> checkMissing(Stream<String> assets)',
    'return assets.map(asset -> get().path(asset)).collect(java.util.stream.Collectors.toList());',
  )
  replaceMethod('FragpipeLocations', 'Path checkMissing(Path file)', 'return file.normalize();')
  replaceMethod(
    'api/DotnetInfo',
    'DefaultArtifactVersion tryGetVersion(String cmd)',
    'return new DefaultArtifactVersion("6.0.0-ui-test");',
  )
  // The older public library lacks these analysis methods. Refuse any test that uses them.
  const excluded = {
    'tools/glyco/GlycanDefinition': [
      'List<GlycanDefinition> read(Path file,',
      'GlycanResidue toResidue(int',
    ],
    'tools/glyco/GlycoMassLoader': [
      'List<String> getDefaultOxoniumIons(',
      'List<String> getDiagnosticIons(',
    ],
    'tools/diann/PlexDiaHelper': ['PlexDiaHelper(int nThreads,'],
    'util/PairScans': ['boolean findScanPairsBruker(', 'boolean detectBrukerScanOrder('],
  }
  for (const [file, methods] of Object.entries(excluded))
    for (const signature of methods)
      replaceMethod(
        file,
        signature,
        'throw new AssertionError("Analysis unavailable in UI tests: ' + file + '");',
      )

  // Replace the dialog interaction only. Keep the actual annotation writer and its field order.
  const tmt = join(src, 'tools/tmtintegrator/TmtiPanel.java')
  const panel = readFileSync(tmt, 'utf8')
  const start = panel.indexOf('    Path saveDir =', panel.indexOf('public void actionEditCreate('))
  const end = panel.indexOf('    // write file', start)
  if (start < 0 || end < 0) throw Error('TMT save dialog not found')
  writeFileSync(
    tmt,
    panel.slice(0, start) +
      `
    Path savePath = Paths.get(System.getProperty("capture.dir"), "annotation.txt");
    List<QuantLabelAnnotation> userAnnotations = List.of(
        new QuantLabelAnnotation("126", "Sample_A"), new QuantLabelAnnotation("127C", "Bridge_Plex1"));
    JFrame parent = null;
` +
      panel.slice(end),
  )
  execFileSync('bash', ['gradlew', '--no-daemon', '--max-workers=4', 'test'], {
    cwd: gui,
    stdio: 'inherit',
    timeout: 240_000,
  })
  const result = join(gui, 'build/captures')
  if (existsSync(join(result, 'blocked-process'))) throw Error('A Swing component requested a subprocess')
  mkdirSync(dest, { recursive: true })
  cpSync(result, dest, { recursive: true })
  cpSync(join(gui, 'build/test-results/test'), join(dest, 'junit'), { recursive: true })
  compressCaptures(join(root, 'workflows'), result, join(dest, 'fixtures'))
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

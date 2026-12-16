"""TEST_ONLY. Verify the already reviewed component. Never run its workflow or its installer."""
import hashlib, json, pathlib, re, sys
P=pathlib.Path
out=P(sys.argv[1])
def checked(path,digest):
    data=P(path).read_bytes()
    if hashlib.sha256(data).hexdigest()!=digest:raise ValueError('source drift')
    return data.decode('utf-8')
def save(name,data):
    with (out/name).open('x',encoding='utf-8') as f:f.write(data)
source=checked('.github/workflows/world-native-bundle-spans-component-test-only.yml','3aa098e18ed917b148337f506ec3bdd249c58f04f1444c358f15b932a9d5d5ca')
versions=checked('pnpm-lock.yaml','bc062e4253463c26fedb4677e695cbfb6aa904ffd1840ec5b7e6d3babe2d8a55')
save('pinned.sql',checked('database/proposals/postwar-current-countries-bundle.sql','e52ae17a39230a9bca26b8f6d90d373e57eb09650b3f5838a295b01d3214a9a1'))
save('publication-boundary.mjs',checked('tests/support/native-publication-join-test-only/publication-boundary.mjs','6d2a23c12717e0bb4b74839d700e74bbe6ce7c3415914ce947d1061348ec5283'))
def heredoc(end):
    v=source.split("<<'"+end+"'\n")[1].split("\n          "+end)[0]
    return ''.join(s[10:]+'\n' for s in v.splitlines())
gen=heredoc('END_GENERATE_MJS')
if hashlib.sha256(gen.encode()).hexdigest()!='0778c8540a785893c871b60eef67d854b6d64633d292bcec7b5cc3ced2dd6025':raise ValueError('generator drift')
save('generate.mjs',gen)
save('package.json',heredoc('END_PACKAGE_JSON'))
# The component had three newer transitive dependencies. Restore every tarball pin
# and integrity from the exact historical World lock before the isolated npm install.
lock=json.loads(heredoc('END_PACKAGE_LOCK_JSON'))
for key,pkg in lock['packages'].items():
    if key=='' :continue
    name=key.removeprefix('node_modules/')
    if not re.fullmatch('[a-z0-9-]+',name):raise ValueError('unexpected dependency')
    (version,integrity),=re.findall(r'^  '+re.escape(name)+r'@([0-9.]+):\n    resolution: \{integrity: (sha512-[^}]+)\}',versions,re.M)
    pkg.update(version=version,integrity=integrity,resolved=f'https://registry.npmjs.org/{name}/-/{name}-{version}.tgz')
if len(lock['packages'])!=15:raise ValueError('dependency set')
save('package-lock.json',json.dumps(lock,indent=2)+'\n')
